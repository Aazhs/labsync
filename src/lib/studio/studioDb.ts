// IndexedDB layer for Faculty Studio (B3.2), plus an in-memory adapter with the same
// interface for tests and for browsers where IndexedDB is unavailable.
//
// Object stores
//   boards   Board records            (the saved copy in demo mode, a cache with Supabase)
//   pages    Page records, by boardId (same)
//   drafts   Latest local copy of a page that is not yet confirmed saved, with the
//            revision it was based on. Used for recovery after a crash or going offline.
//   journal  Every committed Command, appended straight away (auto-increment seq).
//   live     The unfinished stroke per page, written every 500 ms while drawing.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Board, Command, Page, StrokeObject } from './model';

export interface DraftRecord {
  pageId: string;
  boardId: string;
  page: Page;
  /** Server revision the draft was based on. */
  baseRevision: number;
  /** Date.now() of the last local change. */
  updatedAt: number;
  /** Journal entries up to this seq are already included in `page`. */
  journalSeq: number;
}

export interface JournalRecord {
  seq?: number;
  boardId: string;
  pageId: string;
  cmd: Command;
  at: number;
}

export interface LiveRecord {
  pageId: string;
  boardId: string;
  stroke: StrokeObject;
  at: number;
}

export interface StudioDb {
  getBoard(id: string): Promise<Board | undefined>;
  putBoard(board: Board): Promise<void>;
  deleteBoard(id: string): Promise<void>;
  listBoards(ownerId: string): Promise<Board[]>;

  getPage(id: string): Promise<Page | undefined>;
  putPage(page: Page): Promise<void>;
  deletePage(id: string): Promise<void>;
  pagesForBoard(boardId: string): Promise<Page[]>;

  getDraft(pageId: string): Promise<DraftRecord | undefined>;
  putDraft(draft: DraftRecord): Promise<void>;
  deleteDraft(pageId: string): Promise<void>;
  draftsForBoard(boardId: string): Promise<DraftRecord[]>;

  /** Appends a journal entry and returns its sequence number. */
  appendJournal(entry: JournalRecord): Promise<number>;
  journalForBoard(boardId: string): Promise<JournalRecord[]>;
  /** Removes a page's journal entries with seq <= upToSeq. */
  trimJournal(pageId: string, upToSeq: number): Promise<void>;

  putLive(record: LiveRecord): Promise<void>;
  deleteLive(pageId: string): Promise<void>;
  liveForBoard(boardId: string): Promise<LiveRecord[]>;

  /** Removes a board and everything stored for it. */
  purgeBoard(boardId: string): Promise<void>;
}

interface Schema extends DBSchema {
  boards: { key: string; value: Board; indexes: { ownerId: string } };
  pages: { key: string; value: Page; indexes: { boardId: string } };
  drafts: { key: string; value: DraftRecord; indexes: { boardId: string } };
  journal: { key: number; value: JournalRecord; indexes: { boardId: string; pageId: string } };
  live: { key: string; value: LiveRecord; indexes: { boardId: string } };
}

export const STUDIO_DB_NAME = 'labsync-faculty-studio';
const DB_VERSION = 1;

export function createIdbDb(name = STUDIO_DB_NAME): StudioDb {
  let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;
  const db = () =>
    (dbPromise ??= openDB<Schema>(name, DB_VERSION, {
      upgrade(d) {
        d.createObjectStore('boards', { keyPath: 'id' }).createIndex('ownerId', 'ownerId');
        d.createObjectStore('pages', { keyPath: 'id' }).createIndex('boardId', 'boardId');
        d.createObjectStore('drafts', { keyPath: 'pageId' }).createIndex('boardId', 'boardId');
        const j = d.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true });
        j.createIndex('boardId', 'boardId');
        j.createIndex('pageId', 'pageId');
        d.createObjectStore('live', { keyPath: 'pageId' }).createIndex('boardId', 'boardId');
      },
    }));

  return {
    getBoard: async (id) => (await db()).get('boards', id),
    putBoard: async (b) => void (await (await db()).put('boards', b)),
    deleteBoard: async (id) => (await db()).delete('boards', id),
    listBoards: async (ownerId) => (await db()).getAllFromIndex('boards', 'ownerId', ownerId),

    getPage: async (id) => (await db()).get('pages', id),
    putPage: async (p) => void (await (await db()).put('pages', p)),
    deletePage: async (id) => (await db()).delete('pages', id),
    pagesForBoard: async (boardId) => (await db()).getAllFromIndex('pages', 'boardId', boardId),

    getDraft: async (id) => (await db()).get('drafts', id),
    putDraft: async (d) => void (await (await db()).put('drafts', d)),
    deleteDraft: async (id) => (await db()).delete('drafts', id),
    draftsForBoard: async (boardId) => (await db()).getAllFromIndex('drafts', 'boardId', boardId),

    appendJournal: async (entry) => {
      const { seq: _ignored, ...rest } = entry;
      return (await db()).add('journal', rest as JournalRecord);
    },
    journalForBoard: async (boardId) => (await db()).getAllFromIndex('journal', 'boardId', boardId),
    trimJournal: async (pageId, upToSeq) => {
      const tx = (await db()).transaction('journal', 'readwrite');
      let cursor = await tx.store.index('pageId').openCursor(pageId);
      while (cursor) {
        if ((cursor.value.seq ?? 0) <= upToSeq) await cursor.delete();
        cursor = await cursor.continue();
      }
      await tx.done;
    },

    putLive: async (r) => void (await (await db()).put('live', r)),
    deleteLive: async (id) => (await db()).delete('live', id),
    liveForBoard: async (boardId) => (await db()).getAllFromIndex('live', 'boardId', boardId),

    purgeBoard: async (boardId) => {
      const d = await db();
      const tx = d.transaction(['boards', 'pages', 'drafts', 'journal', 'live'], 'readwrite');
      await tx.objectStore('boards').delete(boardId);
      for (const store of ['pages', 'drafts', 'journal', 'live'] as const) {
        const index = tx.objectStore(store).index('boardId');
        let cursor = await index.openCursor(boardId);
        while (cursor) {
          await cursor.delete();
          cursor = await cursor.continue();
        }
      }
      await tx.done;
    },
  };
}

/** Same interface, kept in memory. Used by tests and when IndexedDB is missing. */
export function createMemoryDb(): StudioDb {
  const boards = new Map<string, Board>();
  const pages = new Map<string, Page>();
  const drafts = new Map<string, DraftRecord>();
  const journal = new Map<number, JournalRecord>();
  const live = new Map<string, LiveRecord>();
  let seq = 0;
  const clone = <T,>(v: T): T => structuredClone(v);
  const values = <T,>(m: Map<unknown, T>, pred: (v: T) => boolean) => [...m.values()].filter(pred).map(clone);

  return {
    getBoard: async (id) => clone(boards.get(id)),
    putBoard: async (b) => void boards.set(b.id, clone(b)),
    deleteBoard: async (id) => void boards.delete(id),
    listBoards: async (ownerId) => values(boards, (b) => b.ownerId === ownerId),

    getPage: async (id) => clone(pages.get(id)),
    putPage: async (p) => void pages.set(p.id, clone(p)),
    deletePage: async (id) => void pages.delete(id),
    pagesForBoard: async (boardId) => values(pages, (p) => p.boardId === boardId),

    getDraft: async (id) => clone(drafts.get(id)),
    putDraft: async (d) => void drafts.set(d.pageId, clone(d)),
    deleteDraft: async (id) => void drafts.delete(id),
    draftsForBoard: async (boardId) => values(drafts, (d) => d.boardId === boardId),

    appendJournal: async (entry) => {
      seq += 1;
      journal.set(seq, { ...clone(entry), seq });
      return seq;
    },
    journalForBoard: async (boardId) => values(journal, (j) => j.boardId === boardId),
    trimJournal: async (pageId, upTo) => {
      for (const [k, j] of journal) if (j.pageId === pageId && k <= upTo) journal.delete(k);
    },

    putLive: async (r) => void live.set(r.pageId, clone(r)),
    deleteLive: async (id) => void live.delete(id),
    liveForBoard: async (boardId) => values(live, (r) => r.boardId === boardId),

    purgeBoard: async (boardId) => {
      boards.delete(boardId);
      for (const m of [pages, drafts, journal, live] as Map<unknown, { boardId: string }>[])
        for (const [k, v] of m) if (v.boardId === boardId) m.delete(k);
    },
  };
}

let shared: StudioDb | null = null;

/** The browser's Studio database (IndexedDB, or memory if unavailable). */
export function getStudioDb(): StudioDb {
  if (!shared) shared = typeof indexedDB !== 'undefined' ? createIdbDb() : createMemoryDb();
  return shared;
}
