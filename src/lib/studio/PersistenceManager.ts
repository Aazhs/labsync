// Autosave and recovery for Faculty Studio (B6.3).
//
//   1. Every committed Command (store.onCommitted) is appended to the IndexedDB journal
//      straight away, so a crash loses at most the stroke being drawn.
//   2. The unfinished stroke (store.getLiveStroke) is written every 500 ms.
//   3. About 2 s after edits stop, each changed page is sent to the backend as one
//      snapshot with the revision it was based on. Nothing is sent on pointer movement.
//   4. Offline or failing saves retry with increasing delays (1 s, 2 s, 4 s … 30 s),
//      and immediately when the browser comes back online.
//   5. An outdated revision is a conflict: the page is held, never overwritten, until
//      the teacher chooses which copy to keep.
//
// Sending whole-page snapshots with a revision check makes a retry idempotent: a page
// is never saved twice and objects are never duplicated.

import {
  applyCommandToObjects,
  type Board,
  type Command,
  type Page,
  type StrokeObject,
  type StudioStore,
} from './model';
import { ContentTooLargeError, OfflineError, type PageContent, type StudioBackend } from './backends';
import type { DraftRecord, JournalRecord, StudioDb } from './studioDb';

export type SaveStatus = 'saved' | 'saving' | 'offline' | 'conflict' | 'error';

export interface SaveState {
  status: SaveStatus;
  /** Pages waiting to be saved. */
  pending: number;
  /** Pages in conflict, with the server's copy (null if it was deleted elsewhere). */
  conflicts: { pageId: string; serverPage: Page | null }[];
  message?: string;
  lastSavedAt?: number;
}

export interface PersistenceOptions {
  db: StudioDb;
  backend: StudioBackend;
  store: StudioStore;
  getBoard: () => Board;
  debounceMs?: number;
  liveIntervalMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
}

const contentOf = (p: Page): PageContent => ({ title: p.title, background: p.background, objects: p.objects });

export class PersistenceManager {
  private dirty = new Set<string>();
  private conflicts = new Map<string, Page | null>();
  /** Highest journal seq written per page. */
  private lastSeq = new Map<string, number>();
  private journalQueue: Promise<unknown> = Promise.resolve();
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private retryDelay = 0;
  private syncing: Promise<void> | null = null;
  private resyncRequested = false;
  private lastLive: { pageId: string; stroke: StrokeObject } | null = null;
  private listeners = new Set<(s: SaveState) => void>();
  private state: SaveState = { status: 'saved', pending: 0, conflicts: [] };
  private unsubscribers: (() => void)[] = [];
  private stopped = false;

  private readonly debounceMs: number;
  private readonly liveIntervalMs: number;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;

  constructor(private opts: PersistenceOptions) {
    this.debounceMs = opts.debounceMs ?? 2000;
    this.liveIntervalMs = opts.liveIntervalMs ?? 500;
    this.retryBaseMs = opts.retryBaseMs ?? 1000;
    this.retryMaxMs = opts.retryMaxMs ?? 30000;
  }

  start(): void {
    const { store } = this.opts;
    this.unsubscribers.push(store.onCommitted((cmd) => this.onCommitted(cmd)));
    this.liveTimer = setInterval(() => this.saveLiveStroke(), this.liveIntervalMs);
    if (typeof window !== 'undefined') {
      const online = () => this.syncNow();
      const hide = () => void this.flushDrafts();
      const visibility = () => document.visibilityState === 'hidden' && hide();
      window.addEventListener('online', online);
      window.addEventListener('pagehide', hide);
      document.addEventListener('visibilitychange', visibility);
      this.unsubscribers.push(() => {
        window.removeEventListener('online', online);
        window.removeEventListener('pagehide', hide);
        document.removeEventListener('visibilitychange', visibility);
      });
    }
  }

  /** Stops timers and listeners. Unsaved pages stay in the journal for recovery. */
  stop(): void {
    this.stopped = true;
    this.unsubscribers.forEach((u) => u());
    this.unsubscribers = [];
    if (this.syncTimer) clearTimeout(this.syncTimer);
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.syncTimer = null;
    this.liveTimer = null;
  }

  subscribe(listener: (s: SaveState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): SaveState {
    return this.state;
  }

  private setState(patch: Partial<SaveState>) {
    this.state = {
      ...this.state,
      ...patch,
      pending: this.dirty.size,
      conflicts: [...this.conflicts].map(([pageId, serverPage]) => ({ pageId, serverPage })),
    };
    this.listeners.forEach((l) => l(this.state));
  }

  private onCommitted(cmd: Command) {
    const { db, getBoard } = this.opts;
    const boardId = getBoard().id;
    this.journalQueue = this.journalQueue
      .then(() => db.appendJournal({ boardId, pageId: cmd.pageId, cmd, at: Date.now() }))
      .then((seq) => this.lastSeq.set(cmd.pageId, Math.max(seq, this.lastSeq.get(cmd.pageId) ?? 0)))
      .catch(() => this.setState({ status: 'error', message: 'Could not write to local storage.' }));
    if (cmd.kind === 'add' && cmd.objects.some((o) => o.type === 'stroke')) {
      this.lastLive = null;
      void db.deleteLive(cmd.pageId).catch(() => {});
    }
    this.markDirty(cmd.pageId);
  }

  /** Marks a page as changed (also used for title and background changes). */
  markDirty(pageId: string): void {
    if (this.stopped) return;
    this.dirty.add(pageId);
    if (this.state.status === 'saved') this.setState({ status: 'saving' });
    else this.setState({});
    this.scheduleSync(this.debounceMs);
  }

  /** Forgets a page that was deleted. */
  forgetPage(pageId: string): void {
    this.dirty.delete(pageId);
    this.conflicts.delete(pageId);
    this.setState({ status: this.conflicts.size ? 'conflict' : this.dirty.size ? this.state.status : 'saved' });
  }

  private scheduleSync(ms: number) {
    if (this.stopped) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync();
    }, ms);
  }

  /** Saves right away (e.g. coming back online, or before leaving). */
  syncNow(): Promise<void> {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
    this.retryDelay = 0;
    return this.sync();
  }

  private async saveLiveStroke() {
    const { store, db, getBoard } = this.opts;
    const stroke = store.getLiveStroke();
    const pageId = store.getActivePageId();
    if (!pageId) return;
    if (stroke) {
      if (this.lastLive?.stroke === stroke) return;
      this.lastLive = { pageId, stroke };
      await db.putLive({ pageId, boardId: getBoard().id, stroke, at: Date.now() }).catch(() => {});
    } else if (this.lastLive) {
      const last = this.lastLive;
      this.lastLive = null;
      await db.deleteLive(last.pageId).catch(() => {});
    }
  }

  /** Writes the current state of every unsaved page to IndexedDB. */
  async flushDrafts(): Promise<void> {
    await this.journalQueue;
    await Promise.all([...this.dirty, ...this.conflicts.keys()].map((id) => this.writeDraft(id)));
  }

  private async writeDraft(pageId: string): Promise<number> {
    const { store, db, getBoard } = this.opts;
    const page = store.getPage(pageId);
    const seq = this.lastSeq.get(pageId) ?? 0;
    if (!page) return seq;
    const draft: DraftRecord = {
      pageId, boardId: getBoard().id, page, baseRevision: page.revision, updatedAt: Date.now(), journalSeq: seq,
    };
    await db.putDraft(draft).catch(() => {});
    return seq;
  }

  private async sync(): Promise<void> {
    if (this.stopped) return;
    if (this.syncing) {
      this.resyncRequested = true;
      return this.syncing;
    }
    this.syncing = this.runSync().finally(() => {
      this.syncing = null;
      if (this.resyncRequested && !this.stopped) {
        this.resyncRequested = false;
        if (this.dirty.size) this.scheduleSync(0);
      }
    });
    return this.syncing;
  }

  private async runSync() {
    const { store, db, backend } = this.opts;
    // Journal writes for the commands being saved must land first.
    await this.journalQueue;
    const pageIds = [...this.dirty].filter((id) => !this.conflicts.has(id));
    if (!pageIds.length) {
      this.setState({ status: this.conflicts.size ? 'conflict' : 'saved' });
      return;
    }
    this.setState({ status: 'saving', message: undefined });

    let failure: { offline: boolean; message: string } | null = null;
    for (const pageId of pageIds) {
      const page = store.getPage(pageId);
      if (!page) {
        this.dirty.delete(pageId);
        continue;
      }
      this.dirty.delete(pageId);
      const seq = await this.writeDraft(pageId);
      try {
        const result = await backend.savePage(pageId, page.revision, contentOf(page));
        if (result.status === 'conflict') {
          this.conflicts.set(pageId, result.serverPage);
          continue;
        }
        store.patchPage(pageId, { revision: result.revision });
        const saved = { ...page, revision: result.revision };
        if (backend.kind === 'supabase') await db.putPage(saved).catch(() => {});
        await db.trimJournal(pageId, seq).catch(() => {});
        // Edits that arrived while saving keep the page dirty (and its draft).
        if (!this.dirty.has(pageId)) await db.deleteDraft(pageId).catch(() => {});
        else await this.writeDraft(pageId);
      } catch (err) {
        this.dirty.add(pageId);
        if (err instanceof ContentTooLargeError) {
          failure = { offline: false, message: err.message };
          continue;
        }
        failure = {
          offline: err instanceof OfflineError,
          message: err instanceof OfflineError ? 'Offline — changes are kept on this device.' : (err as Error).message,
        };
        break;
      }
    }

    if (failure) {
      this.retryDelay = this.retryDelay ? Math.min(this.retryMaxMs, this.retryDelay * 2) : this.retryBaseMs;
      this.setState({ status: failure.offline ? 'offline' : 'error', message: failure.message });
      this.scheduleSync(this.retryDelay);
      return;
    }
    this.retryDelay = 0;
    if (this.conflicts.size) {
      this.setState({ status: 'conflict', message: 'This page was changed somewhere else.' });
    } else if (this.dirty.size) {
      this.setState({ status: 'saving' });
      this.scheduleSync(this.debounceMs);
    } else {
      this.setState({ status: 'saved', message: undefined, lastSavedAt: Date.now() });
    }
  }

  /**
   * Settles a conflict.
   *   'mine'   keep this tab's page and save it over the other copy
   *   'theirs' discard this tab's changes and load the saved copy
   */
  async resolveConflict(pageId: string, choice: 'mine' | 'theirs'): Promise<void> {
    const { store, db, backend, getBoard } = this.opts;
    if (!this.conflicts.has(pageId)) return;
    const server = this.conflicts.get(pageId) ?? null;
    const local = store.getPage(pageId);
    this.conflicts.delete(pageId);

    if (choice === 'mine' && local) {
      if (server) store.patchPage(pageId, { revision: server.revision });
      else {
        await backend.createPage({ ...local, revision: 1 });
        store.patchPage(pageId, { revision: 1 });
      }
      this.dirty.add(pageId);
      this.setState({ status: 'saving' });
      await this.syncNow();
      return;
    }

    // Take theirs.
    this.dirty.delete(pageId);
    await db.deleteDraft(pageId).catch(() => {});
    await db.trimJournal(pageId, Number.MAX_SAFE_INTEGER).catch(() => {});
    if (server) {
      const board = getBoard();
      const active = store.getActivePageId();
      const pages = board.pageIds.map((id) => (id === pageId ? server : store.getPage(id))).filter(Boolean) as Page[];
      store.loadBoard(board, pages);
      if (active) store.setActivePage(active);
      if (backend.kind === 'supabase') await db.putPage(server).catch(() => {});
    }
    this.setState({ status: this.conflicts.size ? 'conflict' : this.dirty.size ? 'saving' : 'saved' });
    if (this.dirty.size) this.scheduleSync(0);
  }
}

// ─── Recovery ───────────────────────────────────────────────────────────────

export interface RecoveryResult {
  /** Pages with local changes newer than the saved copy, ready to load. */
  pages: Page[];
  /** Ids of the pages in `pages` that differ from the saved copy. */
  changedPageIds: string[];
  /** Most recent local change, Date.now() ms. */
  newestAt: number;
  /** True if the saved copy moved on since the local changes were made. */
  serverMovedOn: boolean;
}

/**
 * Rebuilds pages from local drafts, the journal and any unfinished stroke.
 * Returns null when there is nothing newer than the saved copy.
 */
export async function recoverBoard(db: StudioDb, boardId: string, saved: Page[]): Promise<RecoveryResult | null> {
  const [drafts, journal, live] = await Promise.all([
    db.draftsForBoard(boardId),
    db.journalForBoard(boardId),
    db.liveForBoard(boardId),
  ]);
  if (!drafts.length && !journal.length && !live.length) return null;

  const draftById = new Map(drafts.map((d) => [d.pageId, d]));
  const byPage = new Map<string, JournalRecord[]>();
  for (const j of journal.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    if (!byPage.has(j.pageId)) byPage.set(j.pageId, []);
    byPage.get(j.pageId)!.push(j);
  }

  const changed: string[] = [];
  let newestAt = 0;
  let serverMovedOn = false;
  const pages = saved.map((serverPage) => {
    const draft = draftById.get(serverPage.id);
    let page: Page = draft ? { ...draft.page } : { ...serverPage };
    let touched = Boolean(draft);
    if (draft) newestAt = Math.max(newestAt, draft.updatedAt);
    for (const j of byPage.get(serverPage.id) ?? []) {
      if (draft && (j.seq ?? 0) <= draft.journalSeq) continue;
      page = { ...page, objects: applyCommandToObjects(page.objects, j.cmd) };
      touched = true;
      newestAt = Math.max(newestAt, j.at);
    }
    const stroke = live.find((l) => l.pageId === serverPage.id);
    if (stroke && !page.objects.some((o) => o.id === stroke.stroke.id) && stroke.stroke.points.length > 1) {
      page = { ...page, objects: [...page.objects, stroke.stroke] };
      touched = true;
      newestAt = Math.max(newestAt, stroke.at);
    }
    if (!touched) return serverPage;
    if (JSON.stringify(contentOf(page)) === JSON.stringify(contentOf(serverPage))) return serverPage;
    if (draft && serverPage.revision > draft.baseRevision) serverMovedOn = true;
    changed.push(serverPage.id);
    // Saving the recovered page should replace the saved copy, so base it on its revision.
    return { ...page, revision: serverPage.revision };
  });

  if (!changed.length) return null;
  return { pages, changedPageIds: changed, newestAt, serverMovedOn };
}

/** Drops all local recovery data for a board (after restoring or discarding it). */
export async function clearRecovery(db: StudioDb, boardId: string): Promise<void> {
  const [drafts, journal, live] = await Promise.all([
    db.draftsForBoard(boardId),
    db.journalForBoard(boardId),
    db.liveForBoard(boardId),
  ]);
  await Promise.all([
    ...drafts.map((d) => db.deleteDraft(d.pageId)),
    ...[...new Set(journal.map((j) => j.pageId))].map((id) => db.trimJournal(id, Number.MAX_SAFE_INTEGER)),
    ...live.map((l) => db.deleteLive(l.pageId)),
  ]);
}
