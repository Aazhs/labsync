import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalBackend, OfflineError, type StudioBackend } from '../src/lib/studio/backends';
import { newBoardRecord } from '../src/lib/studio/BoardManager';
import { createStudioStore as createMockStore } from '../src/lib/studio/store';
import type { Board, Command, StrokeObject } from '../src/lib/studio/model';
import { clearRecovery, PersistenceManager, recoverBoard, type SaveStatus } from '../src/lib/studio/PersistenceManager';
import { createIdbDb, type StudioDb } from '../src/lib/studio/studioDb';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean | Promise<boolean>, what: string, timeout = 3000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(5);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

let n = 0;
function stroke(id = `s${++n}`): StrokeObject {
  return {
    id, type: 'stroke', x: 10, y: 10, rotation: 0, z: n, locked: false,
    points: [[0, 0, 0.5], [5, 5, 0.5], [10, 3, 0.5]], tool: 'pen', color: '#000', size: 4, opacity: 1, preset: 'balanced', pressure: 'simulated',
  };
}
const add = (pageId: string, s = stroke()): Command => ({ kind: 'add', pageId, objects: [s] });

async function setup() {
  const db = createIdbDb(`studio-persist-${Math.random()}`);
  const backend = new LocalBackend(db);
  const { board, pages } = newBoardRecord('teacher-a', 'Test');
  await backend.createBoard(board, pages);
  return { db, backend, board, pageId: pages[0].id };
}

function open(db: StudioDb, backend: StudioBackend, board: Board, pages: Awaited<ReturnType<LocalBackend["loadBoard"]>>, debounceMs = 30) {
  const store = createMockStore();
  store.loadBoard(board, pages!.pages);
  const pm = new PersistenceManager({
    db, backend, store, getBoard: () => board, debounceMs, liveIntervalMs: 10, retryBaseMs: 10, retryMaxMs: 40,
  });
  const statuses: SaveStatus[] = [];
  pm.subscribe((s) => statuses.push(s.status));
  pm.start();
  return { store, pm, statuses };
}

test('commands are journalled straight away and saved after edits stop', async () => {
  const { db, backend, board, pageId } = await setup();
  const { store, pm, statuses } = open(db, backend, board, await backend.loadBoard(board.id));

  store.applyCommand(add(pageId));
  store.applyCommand(add(pageId));
  await waitFor(async () => (await db.journalForBoard(board.id)).length === 2, 'journal entries');
  assert.equal((await db.getPage(pageId))!.objects.length, 0, 'not sent before the debounce');

  await waitFor(() => pm.getState().status === 'saved' && statuses.includes('saving'), 'saved');
  const saved = await db.getPage(pageId);
  assert.equal(saved!.objects.length, 2);
  assert.equal(saved!.revision, 2, 'one save for both edits');
  assert.equal(store.getPage(pageId)!.revision, 2);
  assert.deepEqual(await db.journalForBoard(board.id), [], 'journal trimmed after saving');
  assert.deepEqual(await db.draftsForBoard(board.id), [], 'draft cleared after saving');
  pm.stop();
});

test('crash before saving: reopening recovers the drawing, including an unfinished stroke', async () => {
  const { db, backend, board, pageId } = await setup();
  const first = open(db, backend, board, await backend.loadBoard(board.id), 60_000);
  first.store.applyCommand(add(pageId, stroke('kept')));
  const live = stroke('half-drawn');
  first.store.setLiveStroke(live);
  await waitFor(async () => (await db.journalForBoard(board.id)).length === 1, 'journal');
  await waitFor(async () => (await db.liveForBoard(board.id)).length === 1, 'live stroke');
  first.pm.stop(); // the tab is killed before the 2 s save

  const loaded = await backend.loadBoard(board.id);
  assert.equal(loaded!.pages[0].objects.length, 0, 'nothing reached the saved copy');
  const recovery = await recoverBoard(db, board.id, loaded!.pages);
  assert.ok(recovery, 'there is something to recover');
  assert.deepEqual(recovery.changedPageIds, [pageId]);
  assert.deepEqual(recovery.pages[0].objects.map((o) => o.id), ['kept', 'half-drawn']);
  assert.equal(recovery.serverMovedOn, false);

  // Restoring and saving makes it permanent.
  const second = open(db, backend, board, { board, pages: recovery.pages });
  await clearRecovery(db, board.id);
  second.pm.markDirty(pageId);
  await waitFor(() => second.pm.getState().status === 'saved', 'saved after restore');
  assert.equal((await db.getPage(pageId))!.objects.length, 2);
  assert.equal(await recoverBoard(db, board.id, (await backend.loadBoard(board.id))!.pages), null);
  second.pm.stop();
});

test('offline: changes wait, then sync once with no duplicates', async () => {
  const { db, backend, board, pageId } = await setup();
  let online = false;
  let calls = 0;
  const flaky: StudioBackend = Object.assign(Object.create(backend), {
    kind: 'local',
    async savePage(...args: Parameters<StudioBackend['savePage']>) {
      calls++;
      if (!online) throw new OfflineError();
      return backend.savePage(...args);
    },
  });
  const { store, pm } = open(db, flaky, board, await backend.loadBoard(board.id));
  store.applyCommand(add(pageId));
  store.applyCommand(add(pageId));
  await waitFor(() => pm.getState().status === 'offline', 'offline status');
  await waitFor(() => calls >= 3, 'retries with backoff');
  store.applyCommand(add(pageId));
  online = true;
  await waitFor(() => pm.getState().status === 'saved', 'synced after coming back');
  const saved = await db.getPage(pageId);
  assert.equal(saved!.objects.length, 3, 'all edits, no duplicates');
  assert.equal(new Set(saved!.objects.map((o) => o.id)).size, 3);
  assert.equal(saved!.revision, 2, 'saved exactly once');
  pm.stop();
});

test('two tabs editing the same page: the second sees a conflict and nothing is overwritten', async () => {
  const { db, backend, board, pageId } = await setup();
  const tabA = open(db, backend, board, await backend.loadBoard(board.id));
  const tabB = open(db, backend, board, await backend.loadBoard(board.id));

  tabA.store.applyCommand(add(pageId, stroke('from-a')));
  await waitFor(() => tabA.pm.getState().status === 'saved' && tabA.store.getPage(pageId)!.revision === 2, 'tab A saved');

  tabB.store.applyCommand(add(pageId, stroke('from-b')));
  await waitFor(() => tabB.pm.getState().status === 'conflict', 'tab B in conflict');
  const conflict = tabB.pm.getState().conflicts[0];
  assert.equal(conflict.pageId, pageId);
  assert.deepEqual(conflict.serverPage!.objects.map((o) => o.id), ['from-a']);
  assert.deepEqual((await db.getPage(pageId))!.objects.map((o) => o.id), ['from-a'], 'A was not overwritten');

  // Keep theirs: tab B now shows A's page.
  await tabB.pm.resolveConflict(pageId, 'theirs');
  assert.deepEqual(tabB.store.getPage(pageId)!.objects.map((o) => o.id), ['from-a']);
  assert.equal(tabB.pm.getState().status, 'saved');

  // Keep mine from tab B on a second conflict: B's version replaces A's.
  tabA.store.applyCommand(add(pageId, stroke('a2')));
  await waitFor(() => tabA.store.getPage(pageId)!.revision === 3, 'tab A saved again');
  tabB.store.applyCommand(add(pageId, stroke('b2')));
  await waitFor(() => tabB.pm.getState().status === 'conflict', 'second conflict');
  await tabB.pm.resolveConflict(pageId, 'mine');
  await waitFor(() => tabB.pm.getState().status === 'saved', 'mine saved');
  assert.deepEqual((await db.getPage(pageId))!.objects.map((o) => o.id), ['from-a', 'b2']);
  tabA.pm.stop();
  tabB.pm.stop();
});

test('background and title changes are saved with the page', async () => {
  const { db, backend, board, pageId } = await setup();
  const { store, pm } = open(db, backend, board, await backend.loadBoard(board.id));
  store.patchPage(pageId, { background: 'dark', title: 'Dark page' });
  pm.markDirty(pageId);
  await waitFor(() => pm.getState().status === 'saved', 'saved');
  const saved = await db.getPage(pageId);
  assert.equal(saved!.background, 'dark');
  assert.equal(saved!.title, 'Dark page');
  pm.stop();
});

test('pages over 2 MB are refused with a clear message', async () => {
  const { db, backend, board, pageId } = await setup();
  const { store, pm } = open(db, backend, board, await backend.loadBoard(board.id));
  const huge = stroke('huge');
  huge.points = Array.from({ length: 120_000 }, (_, i) => [i, i, 0.5] as [number, number, number]);
  store.applyCommand(add(pageId, huge));
  await waitFor(() => pm.getState().status === 'error', 'error status');
  assert.match(pm.getState().message!, /too large/);
  pm.stop();
});
