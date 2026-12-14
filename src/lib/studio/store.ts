import { createStore } from 'zustand/vanilla';
import { HistoryManager, isEmptyCommand } from './HistoryManager';
import type { BoardDocument, CanvasObject, Command, Page } from './model';

/**
 * Document store: committed state only. Every change goes through `applyCommand`, which
 * also records it for undo. Undo and redo apply inverse commands through the same path,
 * so `onCommitted` listeners (autosave) hear about every change, including undos.
 */

/** Applies a command to a page and returns the new page. Pure; never mutates `page`. */
export function applyCommandToPage(page: Page, cmd: Command): Page {
  if (cmd.pageId !== page.id) return page;
  switch (cmd.kind) {
    case 'add': {
      const ids = new Set(cmd.objects.map((o) => o.id));
      const kept = page.objects.filter((o) => !ids.has(o.id));
      return { ...page, objects: sortByZ([...kept, ...cmd.objects]) };
    }
    case 'remove': {
      const ids = new Set(cmd.objects.map((o) => o.id));
      return { ...page, objects: page.objects.filter((o) => !ids.has(o.id)) };
    }
    case 'update': {
      const next = new Map(cmd.after.map((o) => [o.id, o]));
      return { ...page, objects: sortByZ(page.objects.map((o) => next.get(o.id) ?? o)) };
    }
    case 'batch':
      return cmd.commands.reduce(applyCommandToPage, page);
  }
}

function sortByZ(objects: CanvasObject[]): CanvasObject[] {
  return objects.every((o, i) => i === 0 || objects[i - 1].z <= o.z)
    ? objects
    : [...objects].sort((a, b) => a.z - b.z);
}

/** The next z-order value for a page (new objects go on top). */
export function nextZ(page: Page): number {
  return page.objects.length === 0 ? 0 : Math.floor(page.objects[page.objects.length - 1].z) + 1;
}

export interface StudioState {
  doc: BoardDocument | null;
  activePageId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  loadBoard(doc: BoardDocument): void;
  setActivePage(pageId: string): void;
  /** Applies a user action and records it for undo. */
  applyCommand(cmd: Command): void;
  undo(): void;
  redo(): void;
}

export type CommittedListener = (cmd: Command) => void;

export function createStudioStore() {
  const listeners = new Set<CommittedListener>();
  const history = new HistoryManager();

  const store = createStore<StudioState>((set, get) => {
    const historyFlags = (pageId: string | null) => ({
      canUndo: pageId ? history.canUndo(pageId) : false,
      canRedo: pageId ? history.canRedo(pageId) : false,
    });

    const apply = (cmd: Command) => {
      const doc = get().doc;
      if (!doc) return;
      set({ doc: { ...doc, pages: doc.pages.map((p) => applyCommandToPage(p, cmd)) } });
      for (const listener of listeners) listener(cmd);
    };

    return {
      doc: null,
      activePageId: null,
      canUndo: false,
      canRedo: false,
      loadBoard(doc) {
        history.clear();
        const activePageId = doc.board.pageIds[0] ?? doc.pages[0]?.id ?? null;
        set({ doc, activePageId, ...historyFlags(activePageId) });
      },
      setActivePage(pageId) {
        if (get().doc?.pages.some((p) => p.id === pageId)) set({ activePageId: pageId, ...historyFlags(pageId) });
      },
      applyCommand(cmd) {
        if (!get().doc || isEmptyCommand(cmd)) return;
        history.record(cmd);
        apply(cmd);
        set(historyFlags(get().activePageId));
      },
      undo() {
        const pageId = get().activePageId;
        const cmd = pageId ? history.undo(pageId) : null;
        if (cmd) apply(cmd);
        set(historyFlags(pageId));
      },
      redo() {
        const pageId = get().activePageId;
        const cmd = pageId ? history.redo(pageId) : null;
        if (cmd) apply(cmd);
        set(historyFlags(pageId));
      },
    };
  });

  return {
    ...store,
    /** Subscribe to every applied command, including undo/redo (for autosave). Returns an unsubscribe function. */
    onCommitted(listener: CommittedListener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type StudioStore = ReturnType<typeof createStudioStore>;

export function activePage(state: StudioState): Page | null {
  return state.doc?.pages.find((p) => p.id === state.activePageId) ?? null;
}
