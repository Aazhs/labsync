import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalBackend } from '../src/lib/studio/backends';
import { BoardManager } from '../src/lib/studio/BoardManager';
import { fixtureBoard } from '../src/lib/studio/fixtures';
import * as Pages from '../src/lib/studio/PageManager';
import { createIdbDb, createMemoryDb } from '../src/lib/studio/studioDb';

for (const [name, makeDb] of [
  ['IndexedDB', () => createIdbDb(`studio-test-${Math.random()}`)],
  ['memory', createMemoryDb],
] as const) {
  test(`boards: create, list, rename, duplicate, delete (${name})`, async () => {
    const db = makeDb();
    const backend = new LocalBackend(db);
    const mine = new BoardManager('teacher-a', backend, db);
    const theirs = new BoardManager('teacher-b', backend, db);

    const board = await mine.create('  Introduction   to Linked Lists ');
    assert.equal(board.title, 'Introduction to Linked Lists');
    assert.equal(board.pageIds.length, 1);

    let list = await mine.list();
    assert.deepEqual(list.map((b) => [b.title, b.pageCount]), [['Introduction to Linked Lists', 1]]);
    assert.deepEqual(await theirs.list(), [], 'another teacher sees no boards');
    assert.equal(await theirs.open(board.id), null, 'another teacher cannot open the board');

    const renamed = await mine.rename(board, 'Linked Lists');
    assert.equal(renamed.title, 'Linked Lists');
    assert.equal((await mine.rename(renamed, '   ')).title, 'Linked Lists', 'blank titles are ignored');

    const copy = await mine.duplicate(board.id);
    assert.notEqual(copy.id, board.id);
    assert.equal(copy.title, 'Linked Lists (copy)');
    assert.notDeepEqual(copy.pageIds, board.pageIds);

    await mine.remove(board.id);
    list = await mine.list();
    assert.deepEqual(list.map((b) => b.id), [copy.id]);
    assert.equal(await mine.open(board.id), null);
    assert.deepEqual(await db.pagesForBoard(board.id), [], 'pages go with the board');
  });
}

test('import stores a board under the teacher with fresh ids', async () => {
  const db = createMemoryDb();
  const mgr = new BoardManager('teacher-a', new LocalBackend(db), db);
  const src = fixtureBoard();
  const imported = await mgr.importBoard(src);
  assert.notEqual(imported.id, src.board.id);
  assert.equal(imported.ownerId, 'teacher-a');
  const opened = await mgr.open(imported.id);
  assert.ok(opened);
  assert.deepEqual(opened.pages.map((p) => p.objects), src.pages.map((p) => p.objects));
  assert.deepEqual(opened.pages.map((p) => p.background), src.pages.map((p) => p.background));
});

test('pages: add, duplicate, rename, background, reorder, delete', () => {
  const { board, pages } = fixtureBoard();
  let state: Pages.BoardState = { board, pages };

  const added = Pages.addPage(state, pages[0].id);
  assert.equal(added.pages[1].id, added.page.id, 'added after the given page');
  assert.equal(added.page.background, pages[0].background, 'inherits the background of the page before');
  assert.deepEqual(added.board.pageIds, added.pages.map((p) => p.id));
  assert.deepEqual(added.pages.map((p) => p.position), [0, 1, 2]);
  state = added;

  const dup = Pages.duplicatePage(state, pages[0].id);
  const original = dup.pages[0], copy = dup.pages[1];
  assert.equal(copy.title, `${original.title} (copy)`);
  assert.equal(copy.objects.length, original.objects.length);
  const origIds = new Set(original.objects.map((o) => o.id));
  assert.ok(copy.objects.every((o) => !origIds.has(o.id)), 'copied objects get new ids');
  const copyIds = new Set(copy.objects.map((o) => o.id));
  for (const o of copy.objects)
    if (o.type === 'flowEdge' || o.type === 'dsEdge') assert.ok('objectId' in o.from && copyIds.has(o.from.objectId) && 'objectId' in o.to && copyIds.has(o.to.objectId), 'connectors follow the copies');
  state = dup;

  const bg = Pages.setBackground(state.pages[2], 'dark');
  assert.equal(bg.background, 'dark');
  assert.equal(state.pages[0].background, 'grid', 'other pages keep their background');

  assert.equal(Pages.renamePage(state.pages[0], '  Recap  ').title, 'Recap');

  const moved = Pages.movePage(state, 0, 3);
  assert.equal(moved.pages[3].id, state.pages[0].id);
  assert.deepEqual(moved.board.pageIds, moved.pages.map((p) => p.id));
  assert.equal(Pages.movedPages(state.pages, moved.pages).length, 4);

  const removed = Pages.deletePage(moved, moved.pages[0].id);
  assert.equal(removed.pages.length, 3);
  assert.deepEqual(removed.pages.map((p) => p.position), [0, 1, 2]);

  const single: Pages.BoardState = { board: { ...board, pageIds: [pages[0].id] }, pages: [pages[0]] };
  assert.throws(() => Pages.deletePage(single, pages[0].id), /at least one page/);
});
