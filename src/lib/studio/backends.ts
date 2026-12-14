// Where saved boards live. Two implementations of one interface:
//   SupabaseBackend  studio_boards / studio_pages + save_studio_page() (supabase/schema.sql)
//   LocalBackend     IndexedDB only, for demo mode (no Supabase configured)
// Both reject outdated page revisions, so conflicts behave the same in either mode.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BACKGROUNDS,
  MAX_PAGE_CONTENT_BYTES,
  type BackgroundKind,
  type Board,
  type BoardSettings,
  type CanvasObject,
  type Page,
} from './model';
import type { StudioDb } from './studioDb';

/** What save_studio_page() stores for a page. */
export interface PageContent {
  title: string;
  background: BackgroundKind;
  objects: CanvasObject[];
}

export type SaveResult =
  | { status: 'saved'; revision: number }
  | { status: 'conflict'; serverPage: Page | null };

/** Thrown when the network is unreachable; the caller retries later. */
export class OfflineError extends Error {
  constructor(message = 'You are offline.') {
    super(message);
    this.name = 'OfflineError';
  }
}

export interface StudioBackend {
  readonly kind: 'supabase' | 'local';
  listBoards(ownerId: string): Promise<{ board: Board; pageCount: number }[]>;
  loadBoard(boardId: string): Promise<{ board: Board; pages: Page[] } | null>;
  createBoard(board: Board, pages: Page[]): Promise<void>;
  /** Saves title, page order and settings. Returns the stored board. */
  updateBoard(board: Board): Promise<Board>;
  deleteBoard(boardId: string): Promise<void>;
  createPage(page: Page): Promise<void>;
  deletePage(pageId: string): Promise<void>;
  /** Saves positions after a reorder. */
  updatePositions(pages: Pick<Page, 'id' | 'position'>[]): Promise<void>;
  savePage(pageId: string, expectedRevision: number, content: PageContent): Promise<SaveResult>;
}

export function contentSize(content: PageContent): number {
  return new TextEncoder().encode(JSON.stringify(content)).length;
}

export class ContentTooLargeError extends Error {
  constructor() {
    super('This page is too large to save (over 2 MB). Move some content to a new page.');
    this.name = 'ContentTooLargeError';
  }
}

// ─── Local (demo mode) ──────────────────────────────────────────────────────

export class LocalBackend implements StudioBackend {
  readonly kind = 'local' as const;
  constructor(private db: StudioDb) {}

  async listBoards(ownerId: string) {
    const boards = await this.db.listBoards(ownerId);
    return boards.map((board) => ({ board, pageCount: board.pageIds.length }));
  }

  async loadBoard(boardId: string) {
    const board = await this.db.getBoard(boardId);
    if (!board) return null;
    const pages = (await this.db.pagesForBoard(boardId)).sort((a, b) => a.position - b.position);
    return { board, pages };
  }

  async createBoard(board: Board, pages: Page[]) {
    await this.db.putBoard(board);
    for (const p of pages) await this.db.putPage(p);
  }

  async updateBoard(board: Board) {
    const saved = { ...board, revision: board.revision + 1, updatedAt: new Date().toISOString() };
    await this.db.putBoard(saved);
    return saved;
  }

  async deleteBoard(boardId: string) {
    await this.db.purgeBoard(boardId);
  }

  async createPage(page: Page) {
    await this.db.putPage(page);
  }

  async deletePage(pageId: string) {
    await this.db.deletePage(pageId);
    await this.db.deleteDraft(pageId);
    await this.db.deleteLive(pageId);
  }

  async updatePositions(list: Pick<Page, 'id' | 'position'>[]) {
    for (const { id, position } of list) {
      const p = await this.db.getPage(id);
      if (p) await this.db.putPage({ ...p, position });
    }
  }

  async savePage(pageId: string, expectedRevision: number, content: PageContent): Promise<SaveResult> {
    if (contentSize(content) > MAX_PAGE_CONTENT_BYTES) throw new ContentTooLargeError();
    const current = await this.db.getPage(pageId);
    if (!current) return { status: 'conflict', serverPage: null };
    if (current.revision !== expectedRevision) return { status: 'conflict', serverPage: current };
    const revision = current.revision + 1;
    await this.db.putPage({ ...current, ...content, revision });
    const board = await this.db.getBoard(current.boardId);
    if (board) await this.db.putBoard({ ...board, updatedAt: new Date().toISOString() });
    return { status: 'saved', revision };
  }
}

// ─── Supabase ───────────────────────────────────────────────────────────────

interface BoardRow {
  id: string;
  owner_id: string;
  title: string;
  page_ids: string[] | null;
  settings: Partial<BoardSettings> | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

interface PageRow {
  id: string;
  board_id: string;
  title: string;
  position: number;
  background: string;
  content: CanvasObject[] | null;
  revision: number;
}

const BOARD_COLUMNS = 'id, owner_id, title, page_ids, settings, revision, created_at, updated_at';
const PAGE_COLUMNS = 'id, board_id, title, position, background, content, revision';

function boardFromRow(r: BoardRow): Board {
  const bg = r.settings?.defaultBackground;
  return {
    id: r.id,
    ownerId: r.owner_id,
    title: r.title,
    pageIds: r.page_ids ?? [],
    settings: { defaultBackground: bg && (BACKGROUNDS as readonly string[]).includes(bg) ? bg : 'plain' },
    revision: r.revision,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function pageFromRow(r: PageRow): Page {
  return {
    id: r.id,
    boardId: r.board_id,
    title: r.title,
    position: r.position,
    background: (BACKGROUNDS as readonly string[]).includes(r.background) ? (r.background as BackgroundKind) : 'plain',
    objects: Array.isArray(r.content) ? r.content : [],
    revision: r.revision,
  };
}

function pageToRow(p: Page, ownerId?: string) {
  return {
    id: p.id,
    board_id: p.boardId,
    ...(ownerId ? { owner_id: ownerId } : {}),
    title: p.title,
    position: p.position,
    background: p.background,
    content: p.objects,
    revision: p.revision,
  };
}

function isNetworkError(err: { message?: string } | null | undefined): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|network|load failed|fetch failed|ECONNREFUSED|timeout/i.test(err?.message || '');
}

type DbResult = { data: unknown; error: { message: string } | null };

function check<T>(result: DbResult, fallback: string): T | null {
  if (result.error) {
    if (isNetworkError(result.error)) throw new OfflineError();
    throw new Error(result.error.message || fallback);
  }
  return result.data as T | null;
}

/** Thin wrapper so network exceptions become OfflineError too. */
async function run<T = unknown>(fn: () => PromiseLike<DbResult>, fallback: string): Promise<T | null> {
  try {
    return check<T>(await fn(), fallback);
  } catch (err) {
    if (err instanceof OfflineError) throw err;
    if (isNetworkError(err as Error)) throw new OfflineError();
    throw err;
  }
}

export class SupabaseBackend implements StudioBackend {
  readonly kind = 'supabase' as const;
  constructor(private sb: SupabaseClient) {}

  async listBoards(ownerId: string) {
    const rows = await run<BoardRow[]>(
      () => this.sb.from('studio_boards').select(BOARD_COLUMNS).eq('owner_id', ownerId).order('updated_at', { ascending: false }),
      'Could not load your boards.'
    );
    return (rows ?? []).map((r) => ({ board: boardFromRow(r), pageCount: r.page_ids?.length ?? 0 }));
  }

  async loadBoard(boardId: string) {
    const rows = await run<BoardRow[]>(
      () => this.sb.from('studio_boards').select(BOARD_COLUMNS).eq('id', boardId).limit(1),
      'Could not open this board.'
    );
    if (!rows?.length) return null;
    const pages = await run<PageRow[]>(
      () => this.sb.from('studio_pages').select(PAGE_COLUMNS).eq('board_id', boardId).order('position'),
      'Could not load the pages of this board.'
    );
    return { board: boardFromRow(rows[0]), pages: (pages ?? []).map(pageFromRow) };
  }

  async createBoard(board: Board, pages: Page[]) {
    await run(
      () => this.sb.from('studio_boards').insert({
        id: board.id, owner_id: board.ownerId, title: board.title, page_ids: board.pageIds, settings: board.settings,
      }),
      'Could not create the board.'
    );
    if (pages.length)
      await run(
        () => this.sb.from('studio_pages').insert(pages.map((p) => pageToRow(p, board.ownerId))),
        'Could not create the pages.'
      );
  }

  async updateBoard(board: Board) {
    const rows = await run<BoardRow[]>(
      () => this.sb
        .from('studio_boards')
        .update({ title: board.title, page_ids: board.pageIds, settings: board.settings, updated_at: new Date().toISOString() })
        .eq('id', board.id)
        .select(BOARD_COLUMNS),
      'Could not save the board.'
    );
    if (!rows?.length) throw new Error('This board no longer exists.');
    return boardFromRow(rows[0]);
  }

  async deleteBoard(boardId: string) {
    await run(() => this.sb.from('studio_boards').delete().eq('id', boardId), 'Could not delete the board.');
  }

  async createPage(page: Page) {
    const board = await run<{ owner_id: string }[]>(
      () => this.sb.from('studio_boards').select('owner_id').eq('id', page.boardId).limit(1),
      'Could not add the page.'
    );
    if (!board?.length) throw new Error('This board no longer exists.');
    await run(() => this.sb.from('studio_pages').insert(pageToRow(page, board[0].owner_id)), 'Could not add the page.');
  }

  async deletePage(pageId: string) {
    await run(() => this.sb.from('studio_pages').delete().eq('id', pageId), 'Could not delete the page.');
  }

  async updatePositions(list: Pick<Page, 'id' | 'position'>[]) {
    for (const { id, position } of list)
      await run(() => this.sb.from('studio_pages').update({ position }).eq('id', id), 'Could not reorder the pages.');
  }

  async savePage(pageId: string, expectedRevision: number, content: PageContent): Promise<SaveResult> {
    if (contentSize(content) > MAX_PAGE_CONTENT_BYTES) throw new ContentTooLargeError();
    let result;
    try {
      result = await this.sb.rpc('save_studio_page', {
        p_page_id: pageId,
        p_expected_revision: expectedRevision,
        p_content: content,
      });
    } catch (err) {
      if (isNetworkError(err as Error)) throw new OfflineError();
      throw err;
    }
    if (result.error) {
      if (/studio_revision_conflict/.test(result.error.message)) {
        const rows = await run<PageRow[]>(
          () => this.sb.from('studio_pages').select(PAGE_COLUMNS).eq('id', pageId).limit(1),
          'Could not load the saved page.'
        );
        return { status: 'conflict', serverPage: rows?.length ? pageFromRow(rows[0]) : null };
      }
      if (/studio_page_not_found/.test(result.error.message)) return { status: 'conflict', serverPage: null };
      if (/studio_content_too_large/.test(result.error.message)) throw new ContentTooLargeError();
      if (isNetworkError(result.error)) throw new OfflineError();
      throw new Error(result.error.message || 'Could not save the page.');
    }
    return { status: 'saved', revision: Number(result.data) };
  }
}
