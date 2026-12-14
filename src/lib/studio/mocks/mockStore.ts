// Mock of Person A's store (S3). It implements the agreed StudioStore interface with a
// plain command history, so the workspace, autosave and export can be built and tested
// before the real store.ts lands. Person A replaces it by changing src/lib/studio/host.ts.

import {
  applyCommandToObjects,
  invertCommand,
  type Board,
  type Command,
  type Page,
  type StrokeObject,
  type StudioStore,
} from '../model';

const HISTORY_LIMIT = 200;

export function createMockStore(): StudioStore {
  let pages = new Map<string, Page>();
  let activePageId: string | null = null;
  let undoStack: Command[] = [];
  let redoStack: Command[] = [];
  let liveStroke: StrokeObject | null = null;
  const committed = new Set<(cmd: Command) => void>();
  const changed = new Set<() => void>();

  const emitChange = () => changed.forEach((l) => l());
  const commit = (cmd: Command) => {
    const page = pages.get(cmd.pageId);
    if (!page) return;
    pages = new Map(pages).set(cmd.pageId, { ...page, objects: applyCommandToObjects(page.objects, cmd) });
    committed.forEach((l) => l(cmd));
    emitChange();
  };

  return {
    applyCommand(cmd) {
      if (!pages.has(cmd.pageId)) return;
      undoStack = [...undoStack, cmd].slice(-HISTORY_LIMIT);
      redoStack = [];
      commit(cmd);
    },
    undo() {
      const cmd = undoStack[undoStack.length - 1];
      if (!cmd) return;
      undoStack = undoStack.slice(0, -1);
      redoStack = [...redoStack, cmd];
      commit(invertCommand(cmd));
    },
    redo() {
      const cmd = redoStack[redoStack.length - 1];
      if (!cmd) return;
      redoStack = redoStack.slice(0, -1);
      undoStack = [...undoStack, cmd];
      commit(cmd);
    },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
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
      undoStack = [];
      redoStack = [];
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
      undoStack = undoStack.filter((c) => c.pageId !== pageId);
      redoStack = redoStack.filter((c) => c.pageId !== pageId);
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
