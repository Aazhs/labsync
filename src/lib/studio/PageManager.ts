// Page operations (B6.2). Pure functions: each returns the new board and page list
// without touching storage, so the workspace can apply them to the store and the
// backend, and tests can check them directly.

import { newId, type BackgroundKind, type Board, type CanvasObject, type ConnectorEnd, type Page } from './model';

export interface BoardState {
  board: Board;
  /** In display order. */
  pages: Page[];
}

export const MAX_PAGES = 100;
export const MAX_TITLE_LENGTH = 80;

export function cleanTitle(title: string, fallback: string): string {
  const t = title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
  return t || fallback;
}

/** Re-numbers positions and the board's page order to match the list. */
function normalise(board: Board, pages: Page[]): BoardState {
  const ordered = pages.map((p, i) => (p.position === i ? p : { ...p, position: i }));
  return { board: { ...board, pageIds: ordered.map((p) => p.id) }, pages: ordered };
}

export function createPage(board: Board, position: number, background?: BackgroundKind, title?: string): Page {
  return {
    id: newId(),
    boardId: board.id,
    title: title ?? `Page ${position + 1}`,
    position,
    background: background ?? board.settings.defaultBackground,
    objects: [],
    revision: 1,
  };
}

/** Adds a blank page after `afterPageId` (or at the end). */
export function addPage(state: BoardState, afterPageId?: string): BoardState & { page: Page } {
  if (state.pages.length >= MAX_PAGES) throw new Error(`A board can have at most ${MAX_PAGES} pages.`);
  const idx = afterPageId ? state.pages.findIndex((p) => p.id === afterPageId) : -1;
  const at = idx >= 0 ? idx + 1 : state.pages.length;
  const prev = state.pages[at - 1];
  const page = createPage(state.board, at, prev?.background, `Page ${state.pages.length + 1}`);
  const pages = [...state.pages.slice(0, at), page, ...state.pages.slice(at)];
  return { ...normalise(state.board, pages), page };
}

/** Copies objects with fresh ids, keeping connectors pointing at the copied nodes. */
export function cloneObjects(objects: CanvasObject[]): CanvasObject[] {
  const ids = new Map(objects.map((o) => [o.id, newId(o.type)]));
  const remap = (end: ConnectorEnd): ConnectorEnd =>
    'objectId' in end ? { objectId: ids.get(end.objectId) ?? end.objectId } : { point: { ...end.point } };
  return objects.map((o) => {
    const copy = { ...structuredClone(o), id: ids.get(o.id)! } as CanvasObject;
    if (copy.type === 'flowEdge' || copy.type === 'dsEdge') {
      copy.from = remap(copy.from);
      copy.to = remap(copy.to);
    }
    return copy;
  });
}

export function duplicatePage(state: BoardState, pageId: string): BoardState & { page: Page } {
  if (state.pages.length >= MAX_PAGES) throw new Error(`A board can have at most ${MAX_PAGES} pages.`);
  const idx = state.pages.findIndex((p) => p.id === pageId);
  if (idx < 0) throw new Error('That page no longer exists.');
  const src = state.pages[idx];
  const page: Page = {
    ...src,
    id: newId(),
    title: cleanTitle(`${src.title} (copy)`, 'Page'),
    objects: cloneObjects(src.objects),
    revision: 1,
    position: idx + 1,
  };
  const pages = [...state.pages.slice(0, idx + 1), page, ...state.pages.slice(idx + 1)];
  return { ...normalise(state.board, pages), page };
}

export function deletePage(state: BoardState, pageId: string): BoardState {
  if (state.pages.length <= 1) throw new Error('A board needs at least one page.');
  if (!state.pages.some((p) => p.id === pageId)) throw new Error('That page no longer exists.');
  return normalise(state.board, state.pages.filter((p) => p.id !== pageId));
}

export function movePage(state: BoardState, from: number, to: number): BoardState {
  const n = state.pages.length;
  if (from < 0 || from >= n || to < 0 || to >= n || from === to) return state;
  const pages = [...state.pages];
  const [moved] = pages.splice(from, 1);
  pages.splice(to, 0, moved);
  return normalise(state.board, pages);
}

export function renamePage(page: Page, title: string): Page {
  return { ...page, title: cleanTitle(title, page.title) };
}

export function setBackground(page: Page, background: BackgroundKind): Page {
  return { ...page, background };
}

/** Pages whose position differs between two states (to save after a reorder). */
export function movedPages(before: Page[], after: Page[]): Pick<Page, 'id' | 'position'>[] {
  const old = new Map(before.map((p) => [p.id, p.position]));
  return after.filter((p) => old.get(p.id) !== p.position).map(({ id, position }) => ({ id, position }));
}
