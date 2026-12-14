'use client';

// Faculty Studio workspace (B2.2): hosts the canvas and everything around it —
// top bar, toolbar, settings, page bar, autosave, recovery, conflicts, equations,
// export and presentation.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, History, X } from 'lucide-react';
import type { TeacherUser } from '@/lib/teacherAuth';
import { OfflineError } from '@/lib/studio/backends';
import { BoardManager, getStudioBackend } from '@/lib/studio/BoardManager';
import { createStudioStore, DEFAULT_TOOL_SETTINGS, loadWhiteboardCanvas, renderPage, TOOL_REGISTRY } from '@/lib/studio/host';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  newId,
  type BackgroundKind,
  type Board,
  type BoardFile,
  type CanvasObject,
  type Command,
  type EquationObject,
  type Page,
  type ToolId,
  type ToolSettings as Settings,
  type Viewport,
  type WhiteboardCanvasHandle,
  type WhiteboardCanvasProps,
} from '@/lib/studio/model';
import * as Pages from '@/lib/studio/PageManager';
import { clearRecovery, PersistenceManager, recoverBoard, type RecoveryResult, type SaveState } from '@/lib/studio/PersistenceManager';
import { loadToolSettings, matchShortcut, saveToolSettings, shortcutList } from '@/lib/studio/shortcuts';
import { getStudioDb } from '@/lib/studio/studioDb';
import type { RenderedEquation } from '@/lib/studio/math';
import { BACKGROUND_SPECS, isDarkBackground } from '@/lib/studio/backgrounds';
import Background from './canvas/Background';
import DrawingToolbar from './DrawingToolbar';
import EquationEditor from './editors/EquationEditor';
import ExportDialog from './ExportDialog';
import PageNavigator from './PageNavigator';
import PresentationMode from './PresentationMode';
import ToolSettings from './ToolSettings';
import TopBar from './TopBar';
import { ConfirmDialog, Dialog } from './ui';

type Phase = 'loading' | 'recovery' | 'ready' | 'missing' | 'error';
type Modal =
  | { kind: 'export' }
  | { kind: 'help' }
  | { kind: 'conflict' }
  | { kind: 'deletePage'; pageId: string }
  | { kind: 'equation'; existing?: EquationObject; at?: { x: number; y: number } }
  | null;

const ZOOM_STEP = 1.2;
const FIT_MARGIN = 48;
const DEFAULT_INK = '#17171a';

export default function TeachingWorkspace({ boardId, teacher }: { boardId: string; teacher: TeacherUser }) {
  const router = useRouter();
  const store = useMemo(() => createStudioStore(), []);
  const db = useMemo(() => getStudioDb(), []);
  const backend = useMemo(() => getStudioBackend(), []);
  const manager = useMemo(() => new BoardManager(teacher.id), [teacher.id]);

  const [Canvas, setCanvas] = useState<ComponentType<WhiteboardCanvasProps> | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const [board, setBoardState] = useState<Board | null>(null);
  const boardRef = useRef<Board | null>(null);
  const [recovery, setRecovery] = useState<RecoveryResult | null>(null);
  const [, setTick] = useState(0);
  const [activeTool, setActiveTool] = useState<ToolId>('pen');
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [settings, setSettings] = useState<Record<ToolId, Settings>>(() => loadToolSettings(DEFAULT_TOOL_SETTINGS));
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 0.5 });
  const [selection, setSelection] = useState<string[]>([]);
  const [save, setSave] = useState<SaveState>({ status: 'saved', pending: 0, conflicts: [] });
  const [modal, setModal] = useState<Modal>(null);
  const [presenting, setPresenting] = useState(false);
  const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const pmRef = useRef<PersistenceManager | null>(null);
  const stageRef = useRef<HTMLElement>(null);
  const fittedRef = useRef(false);
  const canvasRef = useRef<WhiteboardCanvasHandle>(null);

  const setBoard = useCallback((next: Board) => {
    boardRef.current = next;
    setBoardState(next);
  }, []);

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'error') => setToast({ kind, text }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // Re-render on store changes.
  useEffect(() => store.subscribe(() => setTick((n) => n + 1)), [store]);

  useEffect(() => {
    loadWhiteboardCanvas().then((m) => setCanvas(() => m.default));
  }, []);

  useEffect(() => saveToolSettings(settings), [settings]);

  const startPersistence = useCallback(
    (dirty: string[] = []) => {
      const pm = new PersistenceManager({ db, backend, store, getBoard: () => boardRef.current! });
      pm.subscribe(setSave);
      pm.start();
      pmRef.current = pm;
      dirty.forEach((id) => pm.markDirty(id));
    },
    [db, backend, store]
  );

  /** Default ink follows the board colour (black on light pages, white on the dark board). */
  const adaptInk = useCallback((bg: BackgroundKind) => {
    const dark = isDarkBackground(bg);
    const light = BACKGROUND_SPECS.dark.inkOnPage.toLowerCase();
    setSettings((s) => {
      let changed = false;
      const next = { ...s };
      for (const id of ['pen', 'pencil', 'text', 'equation', 'shape'] as ToolId[]) {
        const c = next[id].color.toLowerCase();
        if (dark && c === DEFAULT_INK) next[id] = { ...next[id], color: BACKGROUND_SPECS.dark.inkOnPage };
        else if (!dark && c === light) next[id] = { ...next[id], color: DEFAULT_INK };
        else continue;
        changed = true;
      }
      return changed ? next : s;
    });
  }, []);

  // Load the board, then check for unsaved local work.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let opened: { board: Board; pages: Page[] } | null = null;
      try {
        opened = await manager.open(boardId);
      } catch (err) {
        // Offline with Supabase: fall back to the copy cached on this device.
        if (err instanceof OfflineError) {
          const cachedBoard = await db.getBoard(boardId);
          const cachedPages = cachedBoard ? await db.pagesForBoard(boardId) : [];
          if (cachedBoard && cachedPages.length && cachedBoard.ownerId === teacher.id) {
            opened = { board: cachedBoard, pages: cachedPages.sort((a, b) => a.position - b.position) };
            setOfflineCopy(true);
          }
        }
        if (!opened) {
          if (!cancelled) {
            setLoadError((err as Error).message || 'Could not open this board.');
            setPhase('error');
          }
          return;
        }
      }
      if (cancelled) return;
      if (!opened || !opened.pages.length) {
        setPhase('missing');
        return;
      }
      setBoard(opened.board);
      store.loadBoard(opened.board, opened.pages);
      adaptInk(opened.pages[0].background);
      if (backend.kind === 'supabase') {
        // Cache for offline reopening.
        void db.putBoard(opened.board).catch(() => {});
        opened.pages.forEach((p) => void db.putPage(p).catch(() => {}));
      }
      const rec = await recoverBoard(db, boardId, opened.pages).catch(() => null);
      if (cancelled) return;
      if (rec) {
        setRecovery(rec);
        setPhase('recovery');
      } else {
        startPersistence();
        setPhase('ready');
      }
    })();
    return () => {
      cancelled = true;
      const pm = pmRef.current;
      pmRef.current = null;
      if (pm) void pm.flushDrafts().then(() => pm.syncNow()).finally(() => pm.stop());
    };
  }, [boardId, manager, db, backend, store, teacher.id, setBoard, startPersistence, adaptInk]);

  useEffect(() => {
    if (board) document.title = `${board.title} — Faculty Studio`;
  }, [board]);

  // ─── Derived state ──────────────────────────────────────────────────────

  const pages: Page[] = board ? (board.pageIds.map((id) => store.getPage(id)).filter(Boolean) as Page[]) : [];
  const activePage = pages.find((p) => p.id === store.getActivePageId()) ?? pages[0];
  const effectiveTool: ToolId = spaceHeld ? 'pan' : activeTool;
  const toolDef = TOOL_REGISTRY.find((t) => t.id === activeTool) ?? TOOL_REGISTRY[0];
  const toolSettings = settings[effectiveTool];
  const selectedObjects = activePage ? (selection.map((id) => activePage.objects.find((o) => o.id === id)).filter(Boolean) as CanvasObject[]) : [];

  // ─── Viewport ───────────────────────────────────────────────────────────

  const fitToScreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const scale = Math.max(MIN_ZOOM, Math.min(2, (w - FIT_MARGIN * 2) / PAGE_WIDTH, (h - FIT_MARGIN * 2) / PAGE_HEIGHT));
    setViewport({ scale, x: (w - PAGE_WIDTH * scale) / 2, y: (h - PAGE_HEIGHT * scale) / 2 });
  }, []);

  useLayoutEffect(() => {
    if ((phase === 'ready' || phase === 'recovery') && !fittedRef.current && stageRef.current) {
      fittedRef.current = true;
      fitToScreen();
    }
  }, [phase, fitToScreen]);

  const zoomBy = useCallback((factor: number) => {
    const el = stageRef.current;
    if (!el) return;
    const cx = el.clientWidth / 2, cy = el.clientHeight / 2;
    setViewport((v) => {
      const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.scale * factor));
      const k = scale / v.scale;
      return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  }, []);

  // ─── Board and page operations ──────────────────────────────────────────

  const persistBoard = useCallback(
    (next: Board) => {
      setBoard(next);
      backend
        .updateBoard(next)
        .then((saved) => {
          const cur = boardRef.current;
          if (cur && cur.id === saved.id) setBoard({ ...cur, revision: saved.revision, updatedAt: saved.updatedAt });
        })
        .catch((err: Error) => notify(err instanceof OfflineError ? 'Offline: the page list will be saved when you reconnect. Keep this tab open.' : err.message));
    },
    [backend, setBoard, notify]
  );

  const syncPositions = useCallback(
    (before: Page[], after: Page[]) => {
      for (const p of after) {
        const cur = store.getPage(p.id);
        if (cur && cur.position !== p.position) store.patchPage(p.id, { position: p.position });
      }
      const moved = Pages.movedPages(before, after);
      if (moved.length) backend.updatePositions(moved).catch(() => {});
    },
    [backend, store]
  );

  const selectPage = useCallback(
    (pageId: string) => {
      store.setActivePage(pageId);
      setSelection([]);
      const page = store.getPage(pageId);
      if (page) adaptInk(page.background);
    },
    [store, adaptInk]
  );

  const addOrDuplicatePage = async (dup: boolean, sourceId?: string) => {
    if (!board || !activePage) return;
    try {
      const state = { board, pages };
      const r = dup ? Pages.duplicatePage(state, sourceId ?? activePage.id) : Pages.addPage(state, activePage.id);
      await backend.createPage(r.page);
      store.addPage(r.page);
      syncPositions(pages, r.pages);
      persistBoard(r.board);
      selectPage(r.page.id);
    } catch (err) {
      notify(err instanceof OfflineError ? 'You are offline. Pages can be added once you reconnect.' : (err as Error).message);
    }
  };

  const deletePage = async (pageId: string) => {
    if (!board) return;
    try {
      const r = Pages.deletePage({ board, pages }, pageId);
      const index = pages.findIndex((p) => p.id === pageId);
      await backend.deletePage(pageId);
      pmRef.current?.forgetPage(pageId);
      store.removePage(pageId);
      syncPositions(pages.filter((p) => p.id !== pageId), r.pages);
      persistBoard(r.board);
      selectPage(r.pages[Math.min(index, r.pages.length - 1)].id);
      void db.deleteDraft(pageId).catch(() => {});
    } catch (err) {
      notify(err instanceof OfflineError ? 'You are offline. Pages can be deleted once you reconnect.' : (err as Error).message);
    }
  };

  const movePage = (from: number, to: number) => {
    if (!board) return;
    const r = Pages.movePage({ board, pages }, from, to);
    syncPositions(pages, r.pages);
    persistBoard(r.board);
  };

  const renamePage = (pageId: string, title: string) => {
    const page = store.getPage(pageId);
    if (!page) return;
    const renamed = Pages.renamePage(page, title);
    if (renamed.title === page.title) return;
    store.patchPage(pageId, { title: renamed.title });
    pmRef.current?.markDirty(pageId);
  };

  const setPageBackground = (bg: BackgroundKind) => {
    if (!activePage || activePage.background === bg) return;
    store.patchPage(activePage.id, { background: bg });
    pmRef.current?.markDirty(activePage.id);
    adaptInk(bg);
  };

  const renameBoard = (title: string) => {
    if (!board) return;
    const clean = Pages.cleanTitle(title, board.title);
    if (clean !== board.title) persistBoard({ ...board, title: clean });
  };

  // ─── Canvas callbacks ───────────────────────────────────────────────────

  const onCommand = useCallback((cmd: Command) => store.applyCommand(cmd), [store]);

  const onEditObject = useCallback((obj: CanvasObject) => {
    if (obj.type === 'equation') setModal({ kind: 'equation', existing: obj });
  }, []);

  const onPlace = useCallback((tool: ToolId, point: { x: number; y: number }) => {
    if (tool === 'equation') setModal({ kind: 'equation', at: point });
  }, []);

  const insertEquation = (latex: string, r: RenderedEquation) => {
    if (!activePage || modal?.kind !== 'equation') return;
    if (modal.existing) {
      const after: EquationObject = { ...modal.existing, latex, svg: r.svg, width: r.width, height: r.height };
      store.applyCommand({ kind: 'update', pageId: activePage.id, before: [modal.existing], after: [after] });
    } else {
      const at = modal.at ?? { x: PAGE_WIDTH / 2 - r.width / 2, y: PAGE_HEIGHT / 2 - r.height / 2 };
      const z = activePage.objects.reduce((m, o) => Math.max(m, o.z), 0) + 1;
      const color =
        isDarkBackground(activePage.background) && settings.equation.color.toLowerCase() === DEFAULT_INK
          ? BACKGROUND_SPECS.dark.inkOnPage
          : settings.equation.color;
      const obj: EquationObject = {
        id: newId('equation'), type: 'equation', x: at.x, y: at.y, rotation: 0, z, locked: false,
        latex, svg: r.svg, width: r.width, height: r.height, color,
      };
      store.applyCommand({ kind: 'add', pageId: activePage.id, objects: [obj] });
      setActiveTool('select');
      setSelection([obj.id]);
    }
    setModal(null);
  };

  const importBoard = async (file: BoardFile) => {
    const created = await manager.importBoard(file);
    setModal(null);
    router.push(`/studio/${created.id}`);
  };

  // ─── Keyboard ───────────────────────────────────────────────────────────

  const keyState = useRef({ pages, activePage, selectPage, phase });
  useEffect(() => {
    keyState.current = { pages, activePage, selectPage, phase };
  });

  const blocked = modal !== null || presenting;
  useEffect(() => {
    if (blocked) return;
    const down = (e: KeyboardEvent) => {
      const k = keyState.current;
      if (k.phase !== 'ready') return;
      if (e.key === ' ' && !(e.target as HTMLElement)?.closest?.('input, textarea, select, button, [contenteditable="true"]')) {
        e.preventDefault();
        if (!e.repeat) setSpaceHeld(true);
        return;
      }
      const action = matchShortcut(e, TOOL_REGISTRY);
      // Delete and the zoom keys are handled by the canvas itself (it knows the selection
      // and keeps the zoom centred), so they are only listed in the shortcut panel here.
      if (!action || ['delete', 'zoomIn', 'zoomOut', 'zoomReset'].includes(action.type)) return;
      e.preventDefault();
      const idx = k.pages.findIndex((p) => p.id === k.activePage?.id);
      switch (action.type) {
        case 'tool': setActiveTool(action.tool); setSelection([]); break;
        case 'undo': store.undo(); break;
        case 'redo': store.redo(); break;
        case 'help': setModal({ kind: 'help' }); break;
        case 'nextPage': if (idx < k.pages.length - 1) k.selectPage(k.pages[idx + 1].id); break;
        case 'prevPage': if (idx > 0) k.selectPage(k.pages[idx - 1].id); break;
        case 'present': setPresenting(true); break;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpaceHeld(false);
    };
    const blur = () => setSpaceHeld(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [blocked, store]);

  // ─── Render ─────────────────────────────────────────────────────────────

  if (phase === 'missing' || phase === 'error') {
    return (
      <div className="st-loading" style={{ position: 'fixed' }}>
        <div style={{ textAlign: 'center', maxWidth: 420 }}>
          <AlertTriangle size={28} />
          <h1 style={{ fontSize: 18, margin: '12px 0 6px', color: 'var(--st-text)' }}>
            {phase === 'missing' ? 'This board was not found' : 'Could not open this board'}
          </h1>
          <p style={{ margin: '0 0 16px' }}>
            {phase === 'missing' ? 'It may have been deleted, or it belongs to another account.' : loadError}
          </p>
          <Link href="/studio" className="btn btn-primary">Back to your boards</Link>
        </div>
      </div>
    );
  }

  if (!board || !activePage) {
    return (
      <div className="st-loading" role="status" style={{ position: 'fixed' }}>
        <div className="st-spinner" />
        <span>Opening board…</span>
      </div>
    );
  }

  const conflictPages = save.conflicts.map((c) => ({ ...c, page: store.getPage(c.pageId) }));

  return (
    <div className="st-ws">
      <TopBar
        title={board.title}
        onRename={renameBoard}
        save={save}
        onSaveClick={() => {
          if (save.status === 'conflict') setModal({ kind: 'conflict' });
          else if (save.status === 'offline' || save.status === 'error') void pmRef.current?.syncNow();
        }}
        canUndo={store.canUndo()}
        canRedo={store.canRedo()}
        onUndo={() => store.undo()}
        onRedo={() => store.redo()}
        zoom={viewport.scale}
        onZoomIn={() => zoomBy(ZOOM_STEP)}
        onZoomOut={() => zoomBy(1 / ZOOM_STEP)}
        onZoomFit={fitToScreen}
        onExport={() => setModal({ kind: 'export' })}
        onPresent={() => setPresenting(true)}
        onHelp={() => setModal({ kind: 'help' })}
      />

      <main className="st-stage" ref={stageRef} aria-label="Board">
        <Background kind={activePage.background} viewport={viewport} />
        <div className="st-canvas-host">
          {Canvas ? (
            <Canvas
              page={activePage}
              activeTool={effectiveTool}
              toolSettings={toolSettings}
              viewport={viewport}
              readOnly={phase !== 'ready'}
              onCommand={onCommand}
              onViewportChange={setViewport}
              onEditObject={onEditObject}
              selection={selection}
              onSelectionChange={setSelection}
              onPlace={onPlace}
              onLiveStroke={(s) => store.setLiveStroke(s)}
              onToolChange={setActiveTool}
              ref={canvasRef}
            />
          ) : (
            <div className="st-loading"><div className="st-spinner" /></div>
          )}
        </div>
        <DrawingToolbar
          tools={TOOL_REGISTRY}
          active={effectiveTool}
          onSelect={(t) => {
            setActiveTool(t);
            setSelection([]);
          }}
        />
        <ToolSettings
          tool={toolDef}
          settings={settings[activeTool]}
          onChange={(patch) => setSettings((s) => ({ ...s, [activeTool]: { ...s[activeTool], ...patch } }))}
          background={activePage.background}
          onBackground={setPageBackground}
          selection={activeTool === 'select' ? selectedObjects : []}
          onStyle={(patch) => canvasRef.current?.applyStyle(patch)}
          onSelectionAction={(action) => {
            const c = canvasRef.current;
            if (!c) return;
            if (action === 'delete') c.deleteSelection();
            else if (action === 'duplicate') c.duplicateSelection();
            else if (action === 'front') c.bringToFront();
            else c.sendToBack();
          }}
        />

        {save.status === 'conflict' && modal?.kind !== 'conflict' && (
          <div className="st-banner" role="alert">
            <AlertTriangle size={16} color="#ff9c9c" />
            <span>A page was changed in another tab or device. Your copy is safe until you choose.</span>
            <button className="btn btn-primary" onClick={() => setModal({ kind: 'conflict' })}>Choose version</button>
          </div>
        )}
        {offlineCopy && save.status !== 'conflict' && (
          <div className="st-banner info" role="status">
            <span>Opened the copy saved on this device. Changes sync when you are back online.</span>
            <button className="btn-icon" aria-label="Dismiss" data-tip="Dismiss" onClick={() => setOfflineCopy(false)}><X size={15} /></button>
          </div>
        )}
        {toast && (
          <div className={`st-toast${toast.kind === 'error' ? ' error' : ''}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
            {toast.text}
            <button className="btn-icon" aria-label="Dismiss" onClick={() => setToast(null)}><X size={14} /></button>
          </div>
        )}
      </main>

      <PageNavigator
        pages={pages}
        activePageId={activePage.id}
        renderPage={renderPage}
        onSelect={selectPage}
        onAdd={() => void addOrDuplicatePage(false)}
        onDuplicate={(id) => void addOrDuplicatePage(true, id)}
        onDelete={(id) => setModal({ kind: 'deletePage', pageId: id })}
        onRename={renamePage}
        onMove={movePage}
      />

      {phase === 'recovery' && recovery && (
        <Dialog title="Restore unsaved work?" onClose={() => {}}>
          <p>
            <History size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
            This device has changes to {recovery.changedPageIds.length === 1 ? '1 page' : `${recovery.changedPageIds.length} pages`} from{' '}
            {new Date(recovery.newestAt).toLocaleString()} that were not saved.
            {recovery.serverMovedOn && ' The board has been saved from somewhere else since then; restoring will replace those pages with this device’s version.'}
          </p>
          <div className="st-dialog-actions">
            <button
              className="btn btn-ghost"
              onClick={async () => {
                await clearRecovery(db, boardId);
                setRecovery(null);
                startPersistence();
                setPhase('ready');
              }}
            >
              Discard them
            </button>
            <button
              className="btn btn-primary"
              autoFocus
              onClick={async () => {
                store.loadBoard(board, recovery.pages);
                await clearRecovery(db, boardId);
                setRecovery(null);
                startPersistence(recovery.changedPageIds);
                setPhase('ready');
                notify('Unsaved work restored.', 'info');
              }}
            >
              Restore
            </button>
          </div>
        </Dialog>
      )}

      {modal?.kind === 'conflict' && (
        <Dialog title="Which version should be kept?" onClose={() => setModal(null)}>
          <p>These pages were saved from another tab or device while you were editing. Nothing has been overwritten.</p>
          {conflictPages.map(({ pageId, page, serverPage }) => (
            <div key={pageId} className="st-section">
              <h3>{page?.title ?? 'Page'}</h3>
              <p>
                {serverPage
                  ? `Saved version: ${serverPage.objects.length} items. Your version: ${page?.objects.length ?? 0} items.`
                  : 'This page was deleted elsewhere. Keeping your version restores it.'}
              </p>
              <div className="st-row">
                <button className="btn btn-primary" onClick={() => void pmRef.current?.resolveConflict(pageId, 'mine')}>Keep my version</button>
                {serverPage && (
                  <button className="btn btn-secondary" onClick={() => void pmRef.current?.resolveConflict(pageId, 'theirs')}>Use the saved version</button>
                )}
              </div>
            </div>
          ))}
          {!conflictPages.length && <p>All conflicts are resolved.</p>}
          <div className="st-dialog-actions">
            <button className="btn btn-ghost" onClick={() => setModal(null)}>Close</button>
          </div>
        </Dialog>
      )}

      {modal?.kind === 'deletePage' && (
        <ConfirmDialog
          title="Delete this page?"
          message={<>“{store.getPage(modal.pageId)?.title ?? 'This page'}” and everything on it will be deleted. This cannot be undone.</>}
          confirmLabel="Delete page"
          danger
          onCancel={() => setModal(null)}
          onConfirm={() => {
            const id = modal.pageId;
            setModal(null);
            void deletePage(id);
          }}
        />
      )}

      {modal?.kind === 'equation' && (
        <EquationEditor existing={modal.existing} onInsert={insertEquation} onClose={() => setModal(null)} />
      )}

      {modal?.kind === 'export' && (
        <ExportDialog
          board={board}
          pages={pages}
          activePage={activePage}
          renderPage={renderPage}
          onImport={importBoard}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'help' && (
        <Dialog title="Keyboard shortcuts" onClose={() => setModal(null)} wide>
          <div className="st-shortcuts">
            {shortcutList(TOOL_REGISTRY).map((g) => (
              <div key={g.group}>
                <h3>{g.group}</h3>
                <ul>
                  {g.items.map((i) => (
                    <li key={i.label}><span>{i.label}</span><span className="st-kbd">{i.keys}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p style={{ marginTop: 14 }}>Shortcuts are ignored while you type in a text box, title or code editor.</p>
          <div className="st-dialog-actions">
            <button className="btn btn-primary" onClick={() => setModal(null)}>Done</button>
          </div>
        </Dialog>
      )}

      {presenting && Canvas && (
        <PresentationMode
          pages={pages}
          startPageId={activePage.id}
          Canvas={Canvas}
          settings={settings}
          onCommand={onCommand}
          onPageChange={selectPage}
          onExit={() => setPresenting(false)}
        />
      )}
    </div>
  );
}
