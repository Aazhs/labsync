// Board operations (B3.1, B6.2): list, create, rename, duplicate, delete, reopen.
// All are tied to the signed-in teacher; with Supabase, RLS enforces that too.

import { getSupabase } from '../supabase';
import { LocalBackend, SupabaseBackend, type StudioBackend } from './backends';
import { newId, type BackgroundKind, type Board, type Page } from './model';
import { cleanTitle, cloneObjects, createPage } from './PageManager';
import { getStudioDb, type StudioDb } from './studioDb';

export interface BoardSummary {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: string;
}

let backend: StudioBackend | null = null;

/** Supabase when configured, otherwise this browser's IndexedDB (demo mode). */
export function getStudioBackend(): StudioBackend {
  if (!backend) {
    const sb = getSupabase();
    backend = sb ? new SupabaseBackend(sb) : new LocalBackend(getStudioDb());
  }
  return backend;
}

export const DEFAULT_BOARD_TITLE = 'Untitled board';

export function newBoardRecord(
  ownerId: string,
  title: string,
  background: BackgroundKind = 'plain'
): { board: Board; pages: Page[] } {
  const now = new Date().toISOString();
  const board: Board = {
    id: newId(),
    ownerId,
    title: cleanTitle(title, DEFAULT_BOARD_TITLE),
    pageIds: [],
    settings: { defaultBackground: background },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
  const first = createPage(board, 0);
  return { board: { ...board, pageIds: [first.id] }, pages: [first] };
}

export class BoardManager {
  constructor(
    private ownerId: string,
    private backend: StudioBackend = getStudioBackend(),
    private db: StudioDb = getStudioDb()
  ) {}

  async list(): Promise<BoardSummary[]> {
    const rows = await this.backend.listBoards(this.ownerId);
    return rows
      .map(({ board, pageCount }) => ({ id: board.id, title: board.title, pageCount, updatedAt: board.updatedAt }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(title: string, background: BackgroundKind = 'plain'): Promise<Board> {
    const { board, pages } = newBoardRecord(this.ownerId, title, background);
    await this.backend.createBoard(board, pages);
    return board;
  }

  /** Opens a board; returns null if it doesn't exist or belongs to someone else. */
  async open(boardId: string): Promise<{ board: Board; pages: Page[] } | null> {
    const loaded = await this.backend.loadBoard(boardId);
    if (!loaded || loaded.board.ownerId !== this.ownerId) return null;
    const byId = new Map(loaded.pages.map((p) => [p.id, p]));
    // Keep the board's page order; pages missing from it go at the end.
    const ordered = [
      ...loaded.board.pageIds.map((id) => byId.get(id)).filter(Boolean),
      ...loaded.pages.filter((p) => !loaded.board.pageIds.includes(p.id)),
    ] as Page[];
    const pages = ordered.map((p, i) => ({ ...p, position: i }));
    return { board: { ...loaded.board, pageIds: pages.map((p) => p.id) }, pages };
  }

  async rename(board: Board, title: string): Promise<Board> {
    return this.backend.updateBoard({ ...board, title: cleanTitle(title, board.title) });
  }

  async duplicate(boardId: string): Promise<Board> {
    const src = await this.open(boardId);
    if (!src) throw new Error('That board no longer exists.');
    const now = new Date().toISOString();
    const board: Board = {
      ...src.board,
      id: newId(),
      title: cleanTitle(`${src.board.title} (copy)`, DEFAULT_BOARD_TITLE),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    const pages = src.pages.map((p, i) => ({
      ...p, id: newId(), boardId: board.id, position: i, revision: 1, objects: cloneObjects(p.objects),
    }));
    board.pageIds = pages.map((p) => p.id);
    await this.backend.createBoard(board, pages);
    return board;
  }

  async remove(boardId: string): Promise<void> {
    await this.backend.deleteBoard(boardId);
    await this.db.purgeBoard(boardId).catch(() => {});
  }

  /** Stores an imported board under this teacher with fresh ids. */
  async importBoard(src: { board: Board; pages: Page[] }): Promise<Board> {
    const now = new Date().toISOString();
    const board: Board = { ...src.board, id: newId(), ownerId: this.ownerId, revision: 1, createdAt: now, updatedAt: now };
    const byId = new Map(src.pages.map((p) => [p.id, p]));
    const ordered = src.board.pageIds.map((id) => byId.get(id)!).filter(Boolean);
    const pages = ordered.map((p, i) => ({ ...p, id: newId(), boardId: board.id, position: i, revision: 1 }));
    board.pageIds = pages.map((p) => p.id);
    await this.backend.createBoard(board, pages);
    return board;
  }
}
