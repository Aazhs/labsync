import { HistoryManager, isEmptyCommand } from './HistoryManager';
import { applyCommandToObjects, type Board, type Command, type Page, type StrokeObject, type StudioStore } from './model';

/**
 * Document store: committed state only. Every change goes through `applyCommand`, which
 * also records it for undo (one history per page). Undo and redo apply inverse commands
 * through the same path, so `onCommitted` listeners (autosave) hear about every change,
 * including undos. Implements the StudioStore contract in model.ts.
 */

/** Applies a command to a page and returns the new page. Pure; never mutates `page`. */
export function applyCommandToPage(page: Page, cmd: Command): Page {
  if (cmd.pageId !== page.id) return page;
  const objects = applyCommandToObjects(page.objects, cmd);
  return objects === page.objects ? page : { ...page, objects };
}

/** The next z-order value for a page (new objects go on top). */
export function nextZ(page: Page): number {
  return page.objects.length === 0 ? 0 : Math.floor(page.objects[page.objects.length - 1].z) + 1;
}

export function createStudioStore(): StudioStore {
  let pages = new Map<string, Page>();
  let activePageId: string | null = null;
  let liveStroke: StrokeObject | null = null;
  const history = new HistoryManager();
  const committed = new Set<(cmd: Command) => void>();
  const changed = new Set<() => void>();

  const emitChange = () => changed.forEach((l) => l());
  const apply = (cmd: Command) => {
    const page = pages.get(cmd.pageId);
    if (!page) return;
    pages = new Map(pages).set(cmd.pageId, applyCommandToPage(page, cmd));
    committed.forEach((l) => l(cmd));
    emitChange();
  };

  return {
    applyCommand(cmd) {
      if (!pages.has(cmd.pageId) || isEmptyCommand(cmd)) return;
      history.record(cmd);
      apply(cmd);
    },
    undo() {
      const cmd = activePageId ? history.undo(activePageId) : null;
      if (cmd) apply(cmd);
    },
    redo() {
      const cmd = activePageId ? history.redo(activePageId) : null;
      if (cmd) apply(cmd);
    },
    canUndo: () => (activePageId ? history.canUndo(activePageId) : false),
    canRedo: () => (activePageId ? history.canRedo(activePageId) : false),
    setActivePage(pageId) {
      if (pages.has(pageId) && pageId !== activePageId) {
        activePageId = pageId;
        emitChange();
      }
    },
    getActivePageId: () => activePageId,
    loadBoard(board: Board, list: Page[]) {
      pages = new Map(list.map((p) => [p.id, p]));
      activePageId = board.pageIds.find((id) => pages.has(id)) ?? list[0]?.id ?? null;
      history.clear();
      liveStroke = null;
      emitChange();
    },
    getPage: (id) => pages.get(id),
    addPage(page) {
      pages = new Map(pages).set(page.id, page);
      emitChange();
    },
    removePage(pageId) {
      if (!pages.has(pageId)) return;
      pages = new Map(pages);
      pages.delete(pageId);
      history.clearPage(pageId);
      if (activePageId === pageId) activePageId = pages.keys().next().value ?? null;
      emitChange();
    },
    patchPage(pageId, patch) {
      const page = pages.get(pageId);
      if (!page) return;
      pages = new Map(pages).set(pageId, { ...page, ...patch });
      emitChange();
    },
    onCommitted(listener) {
      committed.add(listener);
      return () => committed.delete(listener);
    },
    subscribe(listener) {
      changed.add(listener);
      return () => changed.delete(listener);
    },
    getLiveStroke: () => liveStroke,
    setLiveStroke(stroke) {
      liveStroke = stroke;
    },
  };
}
