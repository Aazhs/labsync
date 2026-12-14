'use client';

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import dynamic from 'next/dynamic';
import Konva from 'konva';
import { Layer, Shape, Stage } from 'react-konva';
import { DrawingEngine } from '@/lib/studio/DrawingEngine';
import { createDsNode, isCircular, withValues } from '@/lib/studio/dataStructures';
import { createFlowNode } from '@/lib/studio/flowchart';
import {
  boundsToBounds, canRotate, cloneObjects, connectedEdges, containsBounds, edgeEndpoints, eraseStroke, hitTest, isConnectable,
  isEdge, normaliseRect, objectBounds, restyleObject, setTextMeasurer, snapAngle, topmostAt, transformObject,
  IDENTITY, rotateObject, translation, unionBounds, TEXT_LINE_HEIGHT, type Affine, type Bounds, type EdgeObject,
} from '@/lib/studio/geometry';
import { CODE_STARTERS, codeLayout } from '@/lib/studio/highlight';
import {
  newId, type CanvasObject, type CodeObject, type Command, type InkTool, type Point, type ShapeKind, type ShapeObject,
  type StrokeObject, type StylePatch, type TextObject, type Viewport, type WhiteboardCanvasHandle,
  type WhiteboardCanvasProps,
} from '@/lib/studio/model';
import { strokePath } from '@/lib/studio/strokes';
import { nextZ } from '@/lib/studio/store';
import { TOOL_BY_ID, isInkTool } from '@/lib/studio/tools';
import { DEFAULT_VIEWPORT, clampScale, panBy, screenToWorld, wheelZoomFactor, worldToScreen, zoomAt } from '@/lib/studio/viewport';
import ObjectNode, { type Fonts } from './nodes/ObjectNode';
import { paintStroke, strokePath2D } from './nodes/StrokeNode';
import LabelEditor, { type LabelField } from '../editors/LabelEditor';

// Monaco is large: it loads only when a code block is first edited.
const CodeBlockEditor = dynamic(() => import('../editors/CodeEditor'), { ssr: false });

/**
 * The drawing surface. Layers, bottom to top:
 *   background  – page colour (Person B's patterned backgrounds plug in here, task B5.2)
 *   objects     – committed objects from `page`
 *   live        – the stroke or shape being drawn
 *   interaction – selection boxes and handles, marquee, eraser cursor, laser trail
 *
 * The viewport lives in a ref and is applied to the Konva stage directly, so panning
 * and zooming never re-render React. Pointer input is routed here by tool: ink goes to
 * the DrawingEngine, everything else is handled below and committed as Commands.
 */

type Corner = 'nw' | 'ne' | 'se' | 'sw';

type Gesture =
  | { kind: 'idle' }
  | { kind: 'draw' }
  | { kind: 'pan'; pointerId: number; last: Point }
  | { kind: 'pinch'; distance: number; centre: Point }
  | { kind: 'move'; pointerId: number; start: Point; ids: string[] }
  | { kind: 'resize'; pointerId: number; corner: Corner; from: Bounds; ids: string[] }
  | { kind: 'rotate'; pointerId: number; centre: Point; startAngle: number; ids: string[] }
  | { kind: 'marquee'; pointerId: number; start: Point; base: string[] }
  | { kind: 'erase'; pointerId: number; last: Point }
  | { kind: 'shape'; pointerId: number; start: Point }
  | { kind: 'laser'; pointerId: number }
  | { kind: 'connect'; pointerId: number; fromId: string; start: Point; moved: boolean };

interface EraseSession {
  /** Ids of page objects erased (wholly or cut into pieces). */
  removed: Set<string>;
  /** Pieces left over from partial erasing, by id. */
  added: Map<string, StrokeObject>;
}

interface TextEdit {
  object: TextObject;
  isNew: boolean;
  value: string;
}

interface CodeEdit {
  object: CodeObject;
  isNew: boolean;
  value: string;
}

/** Objects whose text is edited in the floating label form. */
type LabelTarget = Extract<CanvasObject, { type: 'flowNode' | 'flowEdge' | 'dsNode' | 'dsEdge' }>;

const hasLabelEditor = (o: CanvasObject): o is LabelTarget =>
  o.type === 'flowNode' || o.type === 'flowEdge' || o.type === 'dsNode' || o.type === 'dsEdge';

/** Tools that place pieces on click and connect them by dragging between them. */
const isPlacementTool = (t: string) => t === 'flowchart' || t === 'dataStructure';

const SELECTION = '#2450d6';
const LASER = '#ff2e2e';
const LASER_FADE_MS = 900;
const HANDLE_PX = 9;
/** Distance (screen px) of the rotation knob above the selection. */
const ROTATE_HANDLE_OFFSET = 24;
const CLIPBOARD_TYPE = 'faculty-studio/objects';
/** Objects copied in this tab; also put on the system clipboard as JSON for other tabs. */
let clipboard: CanvasObject[] = [];

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const sortZ = (objs: CanvasObject[]) => [...objs].sort((a, b) => a.z - b.z);

export default function WhiteboardCanvas({
  page,
  activeTool,
  toolSettings,
  viewport: viewportProp,
  readOnly: readOnlyProp = false,
  allowedTools,
  onCommand,
  onViewportChange,
  selection: selectionProp,
  onSelectionChange,
  onToolChange,
  onEditObject,
  onPlace,
  onLiveStroke,
  ref,
}: WhiteboardCanvasProps & { ref?: Ref<WhiteboardCanvasHandle> }) {
  // Presentation mode is read-only but can still allow a few tools (laser, pen).
  const readOnly = readOnlyProp && !allowedTools?.includes(activeTool);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const liveLayerRef = useRef<Konva.Layer>(null);
  const uiLayerRef = useRef<Konva.Layer>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [fonts, setFonts] = useState<Fonts>({ sans: 'sans-serif', mono: 'monospace' });

  const viewportRef = useRef<Viewport>({ ...DEFAULT_VIEWPORT });
  // A copy of the viewport for the text editor overlay, which is DOM and must follow the canvas.
  const [editorViewport, setEditorViewport] = useState<Viewport>(DEFAULT_VIEWPORT);
  const rectRef = useRef<DOMRect | null>(null);
  const gestureRef = useRef<Gesture>({ kind: 'idle' });
  const touchesRef = useRef(new Map<number, Point>());
  const spaceRef = useRef(false);
  const cursorWorldRef = useRef<Point | null>(null);
  const laserRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const laserFrame = useRef<number | null>(null);

  // Live ink (world coords) and a just-committed stroke kept on the live layer until it
  // shows up in `page`, so there is no one-frame flicker at pen-up.
  const liveRef = useRef<StrokeObject | null>(null);
  const pendingRef = useRef<StrokeObject | null>(null);

  const [selected, setSelectedState] = useState<string[]>([]);
  const selectedRef = useRef<string[]>([]);
  const [preview, setPreviewState] = useState<{ ids: Set<string>; affine: Affine; rotate?: { centre: Point; angle: number } } | null>(null);
  const previewRef = useRef<{ ids: Set<string>; affine: Affine; rotate?: { centre: Point; angle: number } } | null>(null);
  const setPreview = useCallback((p: { ids: Set<string>; affine: Affine; rotate?: { centre: Point; angle: number } } | null) => {
    previewRef.current = p;
    setPreviewState(p);
  }, []);
  const [marquee, setMarquee] = useState<Bounds | null>(null);
  const [draft, setDraftState] = useState<ShapeObject | null>(null);
  const draftRef = useRef<ShapeObject | null>(null);
  const setDraft = useCallback((d: ShapeObject | null) => {
    draftRef.current = d;
    setDraftState(d);
  }, []);
  const [erase, setErase] = useState<EraseSession | null>(null);
  const eraseRef = useRef<EraseSession | null>(null);
  const [editing, setEditing] = useState<TextEdit | null>(null);
  const editingRef = useRef<TextEdit | null>(null);
  const [codeEdit, setCodeEditState] = useState<CodeEdit | null>(null);
  const codeEditRef = useRef<CodeEdit | null>(null);
  const setCodeEdit = useCallback((c: CodeEdit | null) => {
    codeEditRef.current = c;
    setCodeEditState(c);
  }, []);
  const [labelEdit, setLabelEditState] = useState<LabelTarget | null>(null);
  const labelEditRef = useRef<LabelTarget | null>(null);
  const setLabelEdit = useCallback((o: LabelTarget | null) => {
    labelEditRef.current = o;
    setLabelEditState(o);
  }, []);
  /** Connector being dragged out: drawn on the interaction layer. */
  const connectRef = useRef<{ from: Point; to: Point; target: Bounds | null } | null>(null);
  const overlayOpen = useCallback(() => !!(editingRef.current || codeEditRef.current || labelEditRef.current), []);

  const setSelected = useCallback((ids: string[]) => {
    selectedRef.current = ids;
    setSelectedState(ids);
  }, []);

  // Latest props for the native event handlers, which are bound once.
  const propsRef = useRef({
    page, activeTool, toolSettings, readOnly, onCommand, onViewportChange, onToolChange, onEditObject, onPlace, onLiveStroke,
  });
  useEffect(() => {
    propsRef.current = {
      page, activeTool, toolSettings, readOnly, onCommand, onViewportChange, onToolChange, onEditObject, onPlace, onLiveStroke,
    };
    editingRef.current = editing;
  });

  const byId = useMemo(() => new Map<string, CanvasObject>(page.objects.map((o) => [o.id, o])), [page.objects]);
  const byIdRef = useRef(byId);
  useEffect(() => {
    byIdRef.current = byId;
  }, [byId]);

  const emit = useCallback((cmd: Command) => propsRef.current.onCommand(cmd), []);

  // ─── Viewport ──────────────────────────────────────────────────────────────

  const notifyFrame = useRef<number | null>(null);
  const applyViewport = useCallback((v: Viewport) => {
    viewportRef.current = v;
    const stage = stageRef.current;
    if (stage) {
      stage.position({ x: v.x, y: v.y });
      stage.scale({ x: v.scale, y: v.scale });
      stage.batchDraw();
    }
    if (notifyFrame.current === null) {
      notifyFrame.current = requestAnimationFrame(() => {
        notifyFrame.current = null;
        propsRef.current.onViewportChange?.(viewportRef.current);
        // The editors are DOM overlays and must follow the canvas.
        if (editingRef.current || codeEditRef.current || labelEditRef.current) setEditorViewport(viewportRef.current);
      });
    }
  }, []);

  const toLocal = useCallback((clientX: number, clientY: number): Point => {
    const rect = rectRef.current ?? wrapRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => screenToWorld(viewportRef.current, toLocal(clientX, clientY)),
    [toLocal],
  );

  const fitToScreen = useCallback(() => {
    const el = wrapRef.current;
    const b = unionBounds(propsRef.current.page.objects.map((o) => objectBounds(o, byIdRef.current)));
    if (!el || !b) return applyViewport({ ...DEFAULT_VIEWPORT });
    const pad = 48;
    const { width, height } = el.getBoundingClientRect();
    const scale = clampScale(Math.min((width - pad * 2) / Math.max(b.width, 1), (height - pad * 2) / Math.max(b.height, 1), 2));
    applyViewport({ scale, x: width / 2 - (b.x + b.width / 2) * scale, y: height / 2 - (b.y + b.height / 2) * scale });
  }, [applyViewport]);

  // ─── Drawing engine ────────────────────────────────────────────────────────

  const engineRef = useRef<DrawingEngine | null>(null);
  const liveReportedAt = useRef(0);
  useEffect(() => {
    const engine = new DrawingEngine({
      toWorld,
      onFrame: (live) => {
        liveRef.current = live;
        liveLayerRef.current?.batchDraw();
        // Crash recovery: hand the unfinished stroke to the host a few times a second.
        const now = performance.now();
        if (live && now - liveReportedAt.current > 250) {
          liveReportedAt.current = now;
          propsRef.current.onLiveStroke?.(live);
        }
      },
      onCommit: (stroke) => {
        liveReportedAt.current = 0;
        propsRef.current.onLiveStroke?.(null);
        const current = propsRef.current.page;
        const committed = { ...stroke, z: nextZ(current) };
        pendingRef.current = committed;
        liveLayerRef.current?.batchDraw();
        emit({ kind: 'add', pageId: current.id, objects: [committed] });
      },
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [toWorld, emit]);

  // Drop the pending stroke once the committed one is rendered by the objects layer.
  useEffect(() => {
    const pending = pendingRef.current;
    if (pending && page.objects.some((o) => o.id === pending.id)) {
      pendingRef.current = null;
      liveLayerRef.current?.batchDraw();
    }
  }, [page]);

  // ─── Editing operations (used by shortcuts and the imperative handle) ──────

  const selectedObjects = useCallback(
    () => selectedRef.current.map((id) => byIdRef.current.get(id)).filter((o): o is CanvasObject => !!o),
    [],
  );

  const updateObjects = useCallback(
    (before: CanvasObject[], after: CanvasObject[]) => {
      if (before.length) emit({ kind: 'update', pageId: propsRef.current.page.id, before, after });
    },
    [emit],
  );

  const ops = useMemo(() => {
    const pageId = () => propsRef.current.page.id;
    return {
      deleteSelection() {
        const objs = selectedObjects();
        if (!objs.length) return;
        // Connectors attached to a deleted piece go with it.
        const edges = connectedEdges(propsRef.current.page.objects, new Set(objs.map((o) => o.id)));
        emit({ kind: 'remove', pageId: pageId(), objects: [...objs, ...edges] });
        setSelected([]);
      },
      duplicateSelection(offset: Point = { x: 16, y: 16 }) {
        const objs = selectedObjects();
        if (!objs.length) return;
        const copies = cloneObjects(objs, translation(offset.x, offset.y), nextZ(propsRef.current.page));
        emit({ kind: 'add', pageId: pageId(), objects: copies });
        setSelected(copies.map((o) => o.id));
      },
      applyStyle(patch: StylePatch) {
        const objs = selectedObjects();
        updateObjects(objs, objs.map((o) => restyleObject(o, patch)));
      },
      bringToFront() {
        const objs = sortZ(selectedObjects());
        const top = nextZ(propsRef.current.page);
        updateObjects(objs, objs.map((o, i) => ({ ...o, z: top + i })));
      },
      sendToBack() {
        const objs = sortZ(selectedObjects());
        const bottom = (propsRef.current.page.objects[0]?.z ?? 0) - objs.length;
        updateObjects(objs, objs.map((o, i) => ({ ...o, z: bottom + i })));
      },
      nudge(dx: number, dy: number) {
        const objs = selectedObjects();
        updateObjects(objs, objs.map((o) => transformObject(o, translation(dx, dy))));
      },
      selectAll() {
        setSelected(propsRef.current.page.objects.filter((o) => !o.locked).map((o) => o.id));
        propsRef.current.onToolChange?.('select');
      },
      clearSelection() {
        setSelected([]);
      },
      /** Pastes objects (or plain text) centred on the cursor, or the middle of the view. */
      paste(objects: CanvasObject[] | null, text: string | null) {
        const el = wrapRef.current;
        const at =
          cursorWorldRef.current ??
          (el ? screenToWorld(viewportRef.current, { x: el.clientWidth / 2, y: el.clientHeight / 2 }) : { x: 0, y: 0 });
        const z = nextZ(propsRef.current.page);
        let added: CanvasObject[] = [];
        if (objects?.length) {
          const b = unionBounds(objects.map((o) => objectBounds(o)))!;
          added = cloneObjects(objects, translation(at.x - (b.x + b.width / 2), at.y - (b.y + b.height / 2)), z);
        } else if (text?.trim()) {
          const s = propsRef.current.toolSettings;
          added = [{
            id: newId(), type: 'text', x: at.x, y: at.y, rotation: 0, z, locked: false,
            text: text.replace(/\r\n/g, '\n').trimEnd(), fontSize: s.fontSize, color: s.color, width: null,
          }];
        }
        if (!added.length) return;
        emit({ kind: 'add', pageId: pageId(), objects: added });
        setSelected(added.map((o) => o.id));
        propsRef.current.onToolChange?.('select');
      },
    };
  }, [emit, selectedObjects, setSelected, updateObjects]);

  // ─── Text editing ──────────────────────────────────────────────────────────

  const startTextEdit = useCallback((object: TextObject, isNew: boolean) => {
    const edit = { object, isNew, value: object.text };
    editingRef.current = edit;
    setEditorViewport(viewportRef.current);
    setEditing(edit);
    setSelected([]);
  }, [setSelected]);

  const commitTextEdit = useCallback(() => {
    const edit = editingRef.current;
    if (!edit) return;
    editingRef.current = null;
    setEditing(null);
    const text = edit.value.replace(/\s+$/, '');
    const pageId = propsRef.current.page.id;
    if (edit.isNew) {
      if (text) emit({ kind: 'add', pageId, objects: [{ ...edit.object, text, z: nextZ(propsRef.current.page) }] });
    } else if (!text) {
      emit({ kind: 'remove', pageId, objects: [edit.object] });
    } else if (text !== edit.object.text) {
      emit({ kind: 'update', pageId, before: [edit.object], after: [{ ...edit.object, text }] });
    }
  }, [emit]);

  const newTextAt = useCallback(
    (p: Point) => {
      const s = propsRef.current.toolSettings;
      startTextEdit(
        {
          id: newId(), type: 'text', x: p.x, y: p.y - s.fontSize * 0.65, rotation: 0, z: 0, locked: false,
          text: '', fontSize: s.fontSize, color: s.color, width: null,
        },
        true,
      );
    },
    [startTextEdit],
  );

  // ─── Code and label editing ───────────────────────────────────────────────

  const startCodeEdit = useCallback(
    (object: CodeObject, isNew: boolean) => {
      setEditorViewport(viewportRef.current);
      setCodeEdit({ object, isNew, value: object.code });
      setSelected([]);
    },
    [setCodeEdit, setSelected],
  );

  const commitCodeEdit = useCallback(() => {
    const edit = codeEditRef.current;
    if (!edit) return;
    setCodeEdit(null);
    const code = edit.value.replace(/\s+$/, '');
    const page = propsRef.current.page;
    const layout = codeLayout(code, edit.object.fontSize);
    const next = { ...edit.object, code, width: layout.width, height: layout.height };
    if (edit.isNew) {
      if (code) emit({ kind: 'add', pageId: page.id, objects: [{ ...next, z: nextZ(page) }] });
    } else if (!code) {
      emit({ kind: 'remove', pageId: page.id, objects: [edit.object] });
    } else if (code !== edit.object.code) {
      emit({ kind: 'update', pageId: page.id, before: [edit.object], after: [next] });
    }
  }, [emit, setCodeEdit]);

  const onCodeChange = useCallback(
    (value: string) => {
      const current = codeEditRef.current;
      if (current) setCodeEdit({ ...current, value });
    },
    [setCodeEdit],
  );

  const saveLabel = useCallback(
    (values: Record<string, string>) => {
      const target = labelEditRef.current;
      setLabelEdit(null);
      const current = target && byIdRef.current.get(target.id);
      if (!current || !hasLabelEditor(current)) return;
      let next: CanvasObject;
      if (current.type === 'dsNode') {
        const list = ['arrayCell', 'stack', 'queue'].includes(current.kind) ? values.values.split(',') : [values.values];
        next = withValues(current, list, values.label.trim());
      } else {
        next = { ...current, label: values.label.trim() || (current.type === 'flowNode' ? current.label : '') };
      }
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        emit({ kind: 'update', pageId: propsRef.current.page.id, before: [current], after: [next] });
      }
    },
    [emit, setLabelEdit],
  );

  /** Opens the right editor for an object (Enter or double-click). Returns false if it has none. */
  const openEditor = useCallback(
    (o: CanvasObject): boolean => {
      if (o.locked || propsRef.current.readOnly) return false;
      if (o.type === 'equation') {
        if (!propsRef.current.onEditObject) return false;
        propsRef.current.onEditObject(o);
      } else if (o.type === 'text') startTextEdit(o, false);
      else if (o.type === 'code') startCodeEdit(o, false);
      else if (hasLabelEditor(o)) {
        setEditorViewport(viewportRef.current);
        setLabelEdit(o);
      } else return false;
      return true;
    },
    [setLabelEdit, startCodeEdit, startTextEdit],
  );

  // ─── Imperative handle ─────────────────────────────────────────────────────

  useImperativeHandle(
    ref,
    () => ({
      getViewport: () => ({ ...viewportRef.current }),
      setViewport: (v) => applyViewport(v),
      zoomBy: (factor) => {
        const el = wrapRef.current;
        const centre = el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 0, y: 0 };
        applyViewport(zoomAt(viewportRef.current, centre, viewportRef.current.scale * factor));
      },
      resetZoom: () => {
        const el = wrapRef.current;
        const centre = el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 0, y: 0 };
        applyViewport(zoomAt(viewportRef.current, centre, 1));
      },
      fitToScreen,
      applyStyle: ops.applyStyle,
      deleteSelection: ops.deleteSelection,
      duplicateSelection: () => ops.duplicateSelection(),
      bringToFront: ops.bringToFront,
      sendToBack: ops.sendToBack,
      selectAll: ops.selectAll,
      clearSelection: ops.clearSelection,
      getLiveStroke: () => engineRef.current?.getLiveStroke() ?? null,
    }),
    [applyViewport, fitToScreen, ops],
  );

  // ─── Lifecycle: size, fonts, tool and page changes ─────────────────────────

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    Konva.pixelRatio = window.devicePixelRatio || 1;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
      rectRef.current = null;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (size.width > 0) applyViewport(viewportRef.current);
  }, [size, applyViewport]);

  // Use the app's own fonts, and measure text with them so bounds match what's drawn.
  useEffect(() => {
    const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const plexMono = getComputedStyle(document.documentElement).getPropertyValue('--font-plex-mono').trim();
    const mono = `${plexMono ? `${plexMono}, ` : ''}ui-monospace, Menlo, monospace`;
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      setTextMeasurer((text, fontSize) => {
        ctx.font = `${fontSize}px ${family}`;
        return ctx.measureText(text).width;
      });
    }
    let live = true;
    document.fonts?.ready.then(() => live && setFonts({ sans: family, mono }));
    return () => {
      live = false;
    };
  }, []);

  // Leaving the select tool drops the selection; a page switch or read-only mode
  // abandons anything in progress. State is reset while rendering (React's pattern for
  // state that depends on props); the refs the event handlers use are reset after.
  const [resetFor, setResetFor] = useState({ tool: activeTool, pageId: page.id, readOnly });
  if (resetFor.tool !== activeTool || resetFor.pageId !== page.id || resetFor.readOnly !== readOnly) {
    const contextChanged = resetFor.pageId !== page.id || resetFor.readOnly !== readOnly;
    setResetFor({ tool: activeTool, pageId: page.id, readOnly });
    if (activeTool !== 'select' || contextChanged) setSelectedState([]);
    if (contextChanged) {
      setErase(null);
      setPreviewState(null);
      setDraftState(null);
      setMarquee(null);
      setCodeEditState(null);
      setLabelEditState(null);
      setEditing(null);
    }
  }
  useEffect(() => {
    if (activeTool !== 'select') selectedRef.current = [];
  }, [activeTool]);
  useEffect(() => {
    engineRef.current?.cancel();
    pendingRef.current = null;
    gestureRef.current = { kind: 'idle' };
    eraseRef.current = null;
    previewRef.current = null;
    draftRef.current = null;
    selectedRef.current = [];
    codeEditRef.current = null;
    labelEditRef.current = null;
    editingRef.current = null;
    connectRef.current = null;
  }, [page.id, readOnly]);

  // Tell the host what's selected (for the properties panel). Ids that no longer exist,
  // e.g. after an undo, drop out here.
  const liveSelected = useMemo(() => selected.filter((id) => byId.has(id)), [selected, byId]);
  const reportedSelection = useRef('');
  useEffect(() => {
    const key = liveSelected.join(',');
    if (key === reportedSelection.current) return;
    reportedSelection.current = key;
    onSelectionChange?.(liveSelected);
  }, [liveSelected, onSelectionChange]);

  // The host can set the selection too (e.g. after inserting an equation, or clearing it).
  const [selectionFor, setSelectionFor] = useState(selectionProp);
  if (selectionProp !== selectionFor) {
    setSelectionFor(selectionProp);
    if (selectionProp && selectionProp.join(',') !== selected.join(',')) setSelectedState(selectionProp);
  }
  useEffect(() => {
    if (selectionProp && selectionProp.join(',') !== selectedRef.current.join(',')) {
      selectedRef.current = selectionProp;
      reportedSelection.current = selectionProp.join(',');
    }
  }, [selectionProp]);

  // Controlled viewport: follow the host's pans and zooms (zoom buttons, fit, presentation).
  useEffect(() => {
    const v = viewportProp;
    const cur = viewportRef.current;
    if (v && (v.x !== cur.x || v.y !== cur.y || v.scale !== cur.scale)) applyViewport(v);
  }, [viewportProp, applyViewport]);
  useEffect(() => {
    if (liveSelected.length !== selected.length) selectedRef.current = liveSelected;
  }, [liveSelected, selected.length]);

  // ─── Pointer, wheel, keyboard and clipboard input ──────────────────────────

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const engine = {
      begin: (...a: Parameters<DrawingEngine['begin']>) => engineRef.current?.begin(...a),
      move: (e: PointerEvent) => engineRef.current?.move(e),
      end: (e?: PointerEvent) => engineRef.current?.end(e),
      cancel: () => engineRef.current?.cancel(),
    };
    const scale = () => viewportRef.current.scale;
    const redrawUi = () => uiLayerRef.current?.batchDraw();

    const selectionBounds = (ids: string[]): Bounds | null =>
      unionBounds(ids.map((id) => byIdRef.current.get(id)).filter(Boolean).map((o) => objectBounds(o!, byIdRef.current)));

    /** Which resize corner (if any) is under a screen point. */
    const cornerAt = (screen: Point): { corner: Corner; bounds: Bounds } | null => {
      const ids = selectedRef.current;
      if (!ids.length) return null;
      const b = selectionBounds(ids);
      if (!b) return null;
      const pad = 4 / scale();
      const tl = worldToScreen(viewportRef.current, { x: b.x - pad, y: b.y - pad });
      const br = worldToScreen(viewportRef.current, { x: b.x + b.width + pad, y: b.y + b.height + pad });
      const corners: Array<[Corner, Point]> = [
        ['nw', tl], ['ne', { x: br.x, y: tl.y }], ['se', br], ['sw', { x: tl.x, y: br.y }],
      ];
      for (const [corner, c] of corners) {
        if (Math.abs(screen.x - c.x) <= HANDLE_PX && Math.abs(screen.y - c.y) <= HANDLE_PX) return { corner, bounds: b };
      }
      return null;
    };

    /** The rotation handle, if the pointer is on it (only when everything selected can rotate). */
    const rotateHandleAt = (screen: Point): { centre: Point } | null => {
      const ids = selectedRef.current;
      const objs = ids.map((id) => byIdRef.current.get(id));
      if (!ids.length || objs.some((o) => !o || !canRotate(o) || o.locked)) return null;
      const b = selectionBounds(ids);
      if (!b) return null;
      const top = worldToScreen(viewportRef.current, { x: b.x + b.width / 2, y: b.y - 4 / scale() });
      if (Math.hypot(screen.x - top.x, screen.y - (top.y - ROTATE_HANDLE_OFFSET)) > HANDLE_PX + 2) return null;
      return { centre: { x: b.x + b.width / 2, y: b.y + b.height / 2 } };
    };

    // ── Eraser ──
    const eraseAt = (p: Point) => {
      const session = eraseRef.current;
      if (!session) return;
      const { toolSettings } = propsRef.current;
      const radius = Math.max(2, toolSettings.size / 2) / scale();
      const partial = toolSettings.eraserMode === 'partial';
      const pageObjects = propsRef.current.page.objects;
      for (const o of [...pageObjects.filter((x) => !session.removed.has(x.id)), ...session.added.values()]) {
        if (o.locked) continue;
        const isPiece = session.added.has(o.id);
        const drop = () => (isPiece ? session.added.delete(o.id) : session.removed.add(o.id));
        if (partial && o.type === 'stroke') {
          const pieces = eraseStroke(o, p, radius);
          if (!pieces) continue;
          drop();
          for (const piece of pieces) session.added.set(piece.id, piece);
        } else if (hitTest(o, p, radius, byIdRef.current)) {
          drop();
        }
      }
    };
    const eraseAlong = (from: Point, to: Point) => {
      const step = Math.max(1, propsRef.current.toolSettings.size / 4) / scale();
      const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step));
      for (let i = 1; i <= n; i++) eraseAt({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n });
      const s = eraseRef.current!;
      setErase({ removed: new Set(s.removed), added: new Map(s.added) });
    };
    const finishErase = () => {
      const session = eraseRef.current;
      eraseRef.current = null;
      setErase(null);
      if (!session) return;
      const page = propsRef.current.page;
      const removed = page.objects.filter((o) => session.removed.has(o.id));
      removed.push(...connectedEdges(page.objects, session.removed).filter((e) => !session.removed.has(e.id)));
      const added = [...session.added.values()];
      if (!removed.length && !added.length) return;
      emit({
        kind: 'batch',
        pageId: page.id,
        commands: [
          { kind: 'remove', pageId: page.id, objects: removed },
          { kind: 'add', pageId: page.id, objects: added },
        ],
      });
    };

    // ── Shapes ──
    const shapeKind = (): ShapeKind =>
      propsRef.current.activeTool === 'arrow' ? 'arrow' : propsRef.current.toolSettings.shapeKind;
    const draftShape = (start: Point, end: Point, constrain: boolean): ShapeObject => {
      const s = propsRef.current.toolSettings;
      const kind = shapeKind();
      let w = end.x - start.x;
      let h = end.y - start.y;
      if (constrain) {
        if (kind === 'line' || kind === 'arrow') ({ x: w, y: h } = snapAngle(w, h));
        else {
          const side = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * side;
          h = Math.sign(h || 1) * side;
        }
      }
      return {
        id: 'draft', type: 'shape', shape: kind, x: start.x, y: start.y, width: w, height: h, rotation: 0, z: 0,
        locked: false, stroke: s.color, fill: kind === 'line' || kind === 'arrow' ? null : s.fill,
        // A filled shape can drop its outline; an unfilled one always keeps it.
        strokeWidth: s.outline === false && s.fill && kind !== 'line' && kind !== 'arrow' ? 0 : s.size,
        opacity: s.opacity,
      };
    };
    const finishShape = (shape: ShapeObject | null) => {
      if (!shape || (Math.abs(shape.width) < 3 && Math.abs(shape.height) < 3)) return;
      const page = propsRef.current.page;
      let out = { ...shape, id: newId(), z: nextZ(page) };
      if (out.shape !== 'line' && out.shape !== 'arrow') {
        out = { ...out, x: Math.min(out.x, out.x + out.width), y: Math.min(out.y, out.y + out.height), width: Math.abs(out.width), height: Math.abs(out.height) };
      }
      emit({ kind: 'add', pageId: page.id, objects: [out] });
    };

    // ── Connectors (flowchart and data-structure tools) ──
    const connectableAt = (p: Point, except?: string): CanvasObject | null => {
      const objs = propsRef.current.page.objects;
      for (let i = objs.length - 1; i >= 0; i--) {
        const o = objs[i];
        if (o.id !== except && !o.locked && isConnectable(o) && hitTest(o, p, 4 / scale(), byIdRef.current)) return o;
      }
      return null;
    };
    const makeEdge = (fromId: string, toId: string, z: number): EdgeObject => {
      const base = { id: newId(), x: 0, y: 0, rotation: 0, z, locked: false, from: { objectId: fromId }, to: { objectId: toId }, label: '' };
      if (propsRef.current.activeTool === 'flowchart') return { ...base, type: 'flowEdge' };
      const a = byIdRef.current.get(fromId);
      const b = byIdRef.current.get(toId);
      // Tree and graph links are plain lines; pointers between list nodes are arrows.
      const circular = (o?: CanvasObject) => o?.type === 'dsNode' && isCircular(o.kind);
      return { ...base, type: 'dsEdge', directed: !(circular(a) && circular(b)) };
    };
    const placePiece = (at: Point, z: number): CanvasObject => {
      const s = propsRef.current.toolSettings;
      return propsRef.current.activeTool === 'flowchart' ? createFlowNode(s.flowKind, at, z) : createDsNode(s.dsKind, at, z);
    };
    const previewConnector = (fromId: string, to: Point) => {
      const target = connectableAt(to, fromId);
      const probe = { ...makeEdge(fromId, fromId, 0), to: target ? { objectId: target.id } : { point: to } } as EdgeObject;
      const g = edgeEndpoints(probe, byIdRef.current);
      connectRef.current = g ? { from: g.from, to: g.to, target: target ? objectBounds(target) : null } : null;
      redrawUi();
    };
    const finishConnector = (g: Extract<Gesture, { kind: 'connect' }>, at: Point) => {
      connectRef.current = null;
      redrawUi();
      const page = propsRef.current.page;
      const from = byIdRef.current.get(g.fromId);
      if (!from) return;
      if (!g.moved) {
        // A click on a piece with its tool edits its text.
        openEditor(from);
        return;
      }
      const target = connectableAt(at, g.fromId);
      const z = nextZ(page);
      if (target) {
        const exists = page.objects.some(
          (o) => isEdge(o) && 'objectId' in o.from && 'objectId' in o.to &&
            o.from.objectId === g.fromId && o.to.objectId === target.id,
        );
        if (!exists) emit({ kind: 'add', pageId: page.id, objects: [makeEdge(g.fromId, target.id, z)] });
      } else if (Math.hypot(at.x - g.start.x, at.y - g.start.y) > 40 / scale()) {
        // Dragged into empty space: a new piece there, already connected.
        const piece = placePiece(at, z);
        emit({ kind: 'add', pageId: page.id, objects: [piece, makeEdge(g.fromId, piece.id, z + 1)] });
      }
    };

    // ── Laser ──
    const animateLaser = () => {
      if (laserFrame.current !== null) return;
      const tick = () => {
        const now = performance.now();
        laserRef.current = laserRef.current.filter((p) => now - p.t < LASER_FADE_MS);
        redrawUi();
        laserFrame.current = laserRef.current.length ? requestAnimationFrame(tick) : null;
      };
      laserFrame.current = requestAnimationFrame(tick);
    };

    // ── Cursor ──
    const updateCursor = (screen: Point | null, world: Point | null) => {
      const { activeTool, readOnly } = propsRef.current;
      const g = gestureRef.current;
      let cursor = 'default';
      if (g.kind === 'pan') cursor = 'grabbing';
      else if (spaceRef.current || activeTool === 'pan' || readOnly) cursor = 'grab';
      else if (activeTool === 'eraser' || activeTool === 'laser') cursor = 'none';
      else if (isInkTool(activeTool) || activeTool === 'shape' || activeTool === 'arrow' || activeTool === 'code') cursor = 'crosshair';
      else if (isPlacementTool(activeTool)) {
        cursor = g.kind === 'connect' || (world && connectableAt(world)) ? 'alias' : 'crosshair';
      }
      else if (activeTool === 'text') cursor = 'text';
      else if (activeTool === 'select') {
        if (g.kind === 'move') cursor = 'move';
        else if (g.kind === 'resize') cursor = g.corner === 'nw' || g.corner === 'se' ? 'nwse-resize' : 'nesw-resize';
        else if (g.kind === 'rotate') cursor = 'grabbing';
        else if (screen && world) {
          const corner = cornerAt(screen);
          if (!corner && rotateHandleAt(screen)) {
            el.style.cursor = 'grab';
            return;
          }
          if (corner) cursor = corner.corner === 'nw' || corner.corner === 'se' ? 'nwse-resize' : 'nesw-resize';
          else if (topmostAt(propsRef.current.page.objects, world, 4 / scale(), byIdRef.current)) cursor = 'move';
        }
      }
      el.style.cursor = cursor;
    };

    // ── Pointer handlers ──
    const startPinch = () => {
      const [a, b] = [...touchesRef.current.values()];
      gestureRef.current = {
        kind: 'pinch',
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
    };

    const abandonGesture = () => {
      engine.cancel();
      connectRef.current = null;
      eraseRef.current = null;
      setErase(null);
      setPreview(null);
      setDraft(null);
      setMarquee(null);
    };

    const onPointerDown = (e: PointerEvent) => {
      // Only the canvas itself starts gestures; overlays and toolbars never draw.
      if (!(e.target instanceof HTMLCanvasElement)) return;
      rectRef.current = el.getBoundingClientRect();
      if (overlayOpen()) {
        // Clicking the canvas finishes whatever is being edited (the editors save on blur).
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        commitTextEdit();
        commitCodeEdit();
        return;
      }
      const { activeTool, toolSettings, readOnly, page } = propsRef.current;
      const screen = toLocal(e.clientX, e.clientY);
      const world = screenToWorld(viewportRef.current, screen);

      if (e.pointerType === 'touch') {
        touchesRef.current.set(e.pointerId, screen);
        if (touchesRef.current.size >= 2) {
          // A second finger turns the gesture into pinch-zoom and drops whatever was started.
          abandonGesture();
          startPinch();
          return;
        }
      }

      const capture = () => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
      };

      if (e.button === 1 || (e.button === 0 && (spaceRef.current || activeTool === 'pan' || readOnly))) {
        capture();
        gestureRef.current = { kind: 'pan', pointerId: e.pointerId, last: screen };
        updateCursor(screen, world);
        return;
      }
      if (e.button !== 0) return;

      if (isInkTool(activeTool) && TOOL_BY_ID[activeTool].ready) {
        capture();
        gestureRef.current = { kind: 'draw' };
        engine.begin(e, {
          tool: activeTool as InkTool,
          color: toolSettings.color,
          size: toolSettings.size,
          opacity: toolSettings.opacity,
          preset: toolSettings.smoothing,
        });
        return;
      }

      switch (activeTool) {
        case 'select': {
          capture();
          const rot = rotateHandleAt(screen);
          if (rot) {
            const startAngle = (Math.atan2(world.y - rot.centre.y, world.x - rot.centre.x) * 180) / Math.PI;
            gestureRef.current = { kind: 'rotate', pointerId: e.pointerId, centre: rot.centre, startAngle, ids: selectedRef.current };
            break;
          }
          const corner = cornerAt(screen);
          if (corner) {
            gestureRef.current = { kind: 'resize', pointerId: e.pointerId, corner: corner.corner, from: corner.bounds, ids: selectedRef.current };
            break;
          }
          const hit = topmostAt(page.objects, world, 4 / scale(), byIdRef.current);
          if (hit) {
            let ids = selectedRef.current;
            if (e.shiftKey) {
              ids = ids.includes(hit.id) ? ids.filter((id) => id !== hit.id) : [...ids, hit.id];
              setSelected(ids);
              if (!ids.includes(hit.id)) break;
            } else if (!ids.includes(hit.id)) {
              ids = [hit.id];
              setSelected(ids);
            }
            gestureRef.current = { kind: 'move', pointerId: e.pointerId, start: world, ids };
          } else {
            const base = e.shiftKey ? selectedRef.current : [];
            if (!e.shiftKey) setSelected([]);
            gestureRef.current = { kind: 'marquee', pointerId: e.pointerId, start: world, base };
          }
          break;
        }
        case 'eraser':
          capture();
          eraseRef.current = { removed: new Set(), added: new Map() };
          gestureRef.current = { kind: 'erase', pointerId: e.pointerId, last: world };
          eraseAlong(world, world);
          break;
        case 'shape':
        case 'arrow':
          capture();
          gestureRef.current = { kind: 'shape', pointerId: e.pointerId, start: world };
          setDraft(draftShape(world, world, e.shiftKey));
          break;
        case 'text': {
          e.preventDefault();
          const hit = topmostAt(page.objects, world, 4 / scale(), byIdRef.current);
          if (hit?.type === 'text') startTextEdit(hit, false);
          else newTextAt(world);
          break;
        }
        case 'equation': {
          e.preventDefault();
          const hit = topmostAt(page.objects, world, 4 / scale(), byIdRef.current);
          if (hit?.type === 'equation') propsRef.current.onEditObject?.(hit);
          else propsRef.current.onPlace?.('equation', world);
          break;
        }
        case 'laser':
          capture();
          gestureRef.current = { kind: 'laser', pointerId: e.pointerId };
          laserRef.current.push({ ...world, t: performance.now() });
          animateLaser();
          break;
        case 'code': {
          e.preventDefault();
          const hit = topmostAt(page.objects, world, 4 / scale(), byIdRef.current);
          if (hit?.type === 'code') {
            startCodeEdit(hit, false);
          } else {
            const language = toolSettings.codeLanguage;
            const code = CODE_STARTERS[language];
            const layout = codeLayout(code, toolSettings.fontSize);
            startCodeEdit(
              {
                id: newId(), type: 'code', x: world.x, y: world.y, rotation: 0, z: 0, locked: false, language, code,
                fontSize: toolSettings.fontSize, theme: toolSettings.codeTheme, width: layout.width, height: layout.height,
              },
              true,
            );
          }
          break;
        }
        case 'flowchart':
        case 'dataStructure': {
          capture();
          const from = connectableAt(world);
          if (from) {
            gestureRef.current = { kind: 'connect', pointerId: e.pointerId, fromId: from.id, start: world, moved: false };
            previewConnector(from.id, world);
          } else {
            emit({ kind: 'add', pageId: page.id, objects: [placePiece(world, nextZ(page))] });
          }
          break;
        }
      }
      updateCursor(screen, world);
    };

    const onPointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      const screen = toLocal(e.clientX, e.clientY);
      const world = screenToWorld(viewportRef.current, screen);
      if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) touchesRef.current.set(e.pointerId, screen);
      cursorWorldRef.current = world;

      switch (g.kind) {
        case 'draw':
          engine.move(e);
          return;
        case 'pan':
          if (e.pointerId !== g.pointerId) return;
          applyViewport(panBy(viewportRef.current, screen.x - g.last.x, screen.y - g.last.y));
          g.last = screen;
          return;
        case 'pinch': {
          if (touchesRef.current.size < 2) return;
          const [a, b] = [...touchesRef.current.values()];
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const panned = panBy(viewportRef.current, centre.x - g.centre.x, centre.y - g.centre.y);
          applyViewport(zoomAt(panned, centre, panned.scale * (g.distance > 0 ? distance / g.distance : 1)));
          g.distance = distance;
          g.centre = centre;
          return;
        }
        case 'move':
          if (e.pointerId !== g.pointerId) return;
          setPreview({ ids: new Set(g.ids), affine: translation(world.x - g.start.x, world.y - g.start.y) });
          return;
        case 'rotate': {
          if (e.pointerId !== g.pointerId) return;
          let angle = (Math.atan2(world.y - g.centre.y, world.x - g.centre.x) * 180) / Math.PI - g.startAngle;
          if (e.shiftKey) angle = Math.round(angle / 15) * 15;
          setPreview({ ids: new Set(g.ids), affine: IDENTITY, rotate: { centre: g.centre, angle } });
          return;
        }
        case 'resize': {
          if (e.pointerId !== g.pointerId) return;
          const f = g.from;
          const anchor = {
            x: g.corner === 'nw' || g.corner === 'sw' ? f.x + f.width : f.x,
            y: g.corner === 'nw' || g.corner === 'ne' ? f.y + f.height : f.y,
          };
          const min = 4 / scale();
          let w = Math.max(min, Math.abs(world.x - anchor.x));
          let h = Math.max(min, Math.abs(world.y - anchor.y));
          if (e.shiftKey && f.width > 0 && f.height > 0) {
            const k = Math.max(w / f.width, h / f.height);
            w = f.width * k;
            h = f.height * k;
          }
          const to = {
            x: anchor.x === f.x ? f.x : anchor.x - w,
            y: anchor.y === f.y ? f.y : anchor.y - h,
            width: w,
            height: h,
          };
          setPreview({ ids: new Set(g.ids), affine: boundsToBounds(f, to) });
          return;
        }
        case 'marquee': {
          if (e.pointerId !== g.pointerId) return;
          const box = normaliseRect(g.start, world);
          setMarquee(box);
          const inside = propsRef.current.page.objects
            .filter((o) => !o.locked && containsBounds(box, objectBounds(o, byIdRef.current)))
            .map((o) => o.id);
          setSelected([...new Set([...g.base, ...inside])]);
          return;
        }
        case 'erase':
          if (e.pointerId !== g.pointerId) return;
          eraseAlong(g.last, world);
          g.last = world;
          redrawUi();
          return;
        case 'shape':
          if (e.pointerId !== g.pointerId) return;
          setDraft(draftShape(g.start, world, e.shiftKey));
          return;
        case 'laser':
          if (e.pointerId !== g.pointerId) return;
          laserRef.current.push({ ...world, t: performance.now() });
          animateLaser();
          return;
        case 'connect':
          if (e.pointerId !== g.pointerId) return;
          if (Math.hypot(world.x - g.start.x, world.y - g.start.y) > 4 / scale()) g.moved = true;
          previewConnector(g.fromId, world);
          updateCursor(screen, world);
          return;
        case 'idle':
          updateCursor(screen, world);
          if (propsRef.current.activeTool === 'eraser' || propsRef.current.activeTool === 'laser') redrawUi();
          return;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const g = gestureRef.current;
      touchesRef.current.delete(e.pointerId);
      const world = screenToWorld(viewportRef.current, toLocal(e.clientX, e.clientY));
      const mine = 'pointerId' in g ? g.pointerId === e.pointerId : true;
      if (!mine) return;

      switch (g.kind) {
        case 'draw':
          // pointercancel still keeps what was written; the browser took the pointer, not the teacher.
          engine.end(e.type === 'pointercancel' ? undefined : e);
          break;
        case 'pinch':
          if (touchesRef.current.size >= 2) return;
          break;
        case 'move': {
          setPreview(null);
          const dx = world.x - g.start.x, dy = world.y - g.start.y;
          if (e.type !== 'pointercancel' && (dx !== 0 || dy !== 0)) {
            const objs = g.ids.map((id) => byIdRef.current.get(id)).filter((o): o is CanvasObject => !!o);
            updateObjects(objs, objs.map((o) => transformObject(o, translation(dx, dy))));
          }
          break;
        }
        case 'rotate': {
          const p = previewRef.current;
          setPreview(null);
          if (p?.rotate && p.rotate.angle && e.type !== 'pointercancel') {
            const { centre, angle } = p.rotate;
            const objs = g.ids.map((id) => byIdRef.current.get(id)).filter((o): o is CanvasObject => !!o);
            updateObjects(objs, objs.map((o) => rotateObject(o, centre, angle)));
          }
          break;
        }
        case 'resize': {
          const p = previewRef.current;
          setPreview(null);
          if (p && e.type !== 'pointercancel') {
            const objs = g.ids.map((id) => byIdRef.current.get(id)).filter((o): o is CanvasObject => !!o);
            updateObjects(objs, objs.map((o) => transformObject(o, p.affine)));
          }
          break;
        }
        case 'marquee':
          setMarquee(null);
          break;
        case 'erase':
          finishErase();
          break;
        case 'shape': {
          const d = draftRef.current;
          setDraft(null);
          if (e.type !== 'pointercancel') finishShape(d);
          break;
        }
        case 'connect':
          if (e.type === 'pointercancel') {
            connectRef.current = null;
            redrawUi();
          } else {
            finishConnector(g, world);
          }
          break;
      }
      gestureRef.current = { kind: 'idle' };
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      updateCursor(toLocal(e.clientX, e.clientY), world);
    };

    const onPointerLeave = () => {
      cursorWorldRef.current = null;
      redrawUi();
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement) || propsRef.current.readOnly) return;
      const { activeTool, page } = propsRef.current;
      if (activeTool !== 'select') return;
      const world = toWorld(e.clientX, e.clientY);
      const hit = topmostAt(page.objects, world, 4 / scale(), byIdRef.current);
      if (hit) openEditor(hit);
      else newTextAt(world);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      rectRef.current = el.getBoundingClientRect();
      // Horizontal movement without ctrl only comes from trackpads: treat it as a two-finger pan.
      if (!e.ctrlKey && e.deltaX !== 0) {
        applyViewport(panBy(viewportRef.current, -e.deltaX, -e.deltaY));
        return;
      }
      const v = viewportRef.current;
      applyViewport(zoomAt(v, toLocal(e.clientX, e.clientY), v.scale * wheelZoomFactor(e.deltaY, e.deltaMode)));
    };

    // ── Keyboard ──
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || overlayOpen()) return;
      const mod = e.metaKey || e.ctrlKey;
      const editable = !propsRef.current.readOnly;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!spaceRef.current) {
          spaceRef.current = true;
          updateCursor(null, null);
        }
        return;
      }
      // Zoom works everywhere (and stops the browser zooming the whole page).
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const c = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
        return applyViewport(zoomAt(viewportRef.current, c, viewportRef.current.scale * 1.2));
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        const c = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
        return applyViewport(zoomAt(viewportRef.current, c, viewportRef.current.scale / 1.2));
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        return applyViewport(zoomAt(viewportRef.current, { x: el.clientWidth / 2, y: el.clientHeight / 2 }, 1));
      }
      if (e.shiftKey && e.code === 'Digit1' && !mod) {
        e.preventDefault();
        return fitToScreen();
      }
      if (!editable) return;

      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        return ops.selectAll();
      }
      if (e.key === 'Escape') {
        if (gestureRef.current.kind !== 'idle') {
          abandonGesture();
          gestureRef.current = { kind: 'idle' };
        }
        return ops.clearSelection();
      }
      if (!selectedRef.current.length) return;
      if (e.key === 'Enter' && !mod && selectedRef.current.length === 1) {
        const only = byIdRef.current.get(selectedRef.current[0]);
        if (only && openEditor(only)) e.preventDefault();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        return ops.deleteSelection();
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        return ops.duplicateSelection();
      }
      if (mod && e.shiftKey && e.code === 'BracketRight') {
        e.preventDefault();
        return ops.bringToFront();
      }
      if (mod && e.shiftKey && e.code === 'BracketLeft') {
        e.preventDefault();
        return ops.sendToBack();
      }
      const arrows: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
      const dir = arrows[e.key];
      if (dir && !mod) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        ops.nudge(dir.x * step, dir.y * step);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceRef.current = false;
        updateCursor(null, null);
      }
    };
    const onBlur = () => {
      spaceRef.current = false;
    };

    // ── Clipboard ──
    const onCopy = (e: ClipboardEvent) => {
      if (isTyping(e.target) || overlayOpen()) return;
      const objs = selectedObjects();
      if (!objs.length) return;
      clipboard = objs;
      e.clipboardData?.setData('text/plain', JSON.stringify({ type: CLIPBOARD_TYPE, objects: objs }));
      e.preventDefault();
    };
    const onCut = (e: ClipboardEvent) => {
      if (isTyping(e.target) || overlayOpen() || propsRef.current.readOnly || !selectedRef.current.length) return;
      onCopy(e);
      ops.deleteSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || overlayOpen() || propsRef.current.readOnly) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      let objects: CanvasObject[] | null = null;
      try {
        const parsed = JSON.parse(text);
        if (parsed?.type === CLIPBOARD_TYPE && Array.isArray(parsed.objects)) objects = parsed.objects;
      } catch {
        // Plain text: becomes a text object.
      }
      if (!objects && !text && clipboard.length) objects = clipboard;
      e.preventDefault();
      ops.paste(objects, objects ? null : text);
    };

    const onScroll = () => {
      rectRef.current = null;
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('dblclick', onDoubleClick);
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('dblclick', onDoubleClick);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('scroll', onScroll, true);
      if (laserFrame.current !== null) cancelAnimationFrame(laserFrame.current);
      laserFrame.current = null;
    };
  }, [applyViewport, commitCodeEdit, commitTextEdit, emit, fitToScreen, newTextAt, openEditor, ops, overlayOpen, selectedObjects, setDraft, setPreview, setSelected, startCodeEdit, startTextEdit, toLocal, toWorld, updateObjects]);

  // ─── Render ────────────────────────────────────────────────────────────────

  // What the objects layer shows: the page, with an eraser drag's changes and the text
  // being edited applied on top.
  const displayed = useMemo(() => {
    let objs = page.objects;
    if (erase) {
      // Connectors of an erased piece disappear with it.
      const gone = new Set([...erase.removed, ...connectedEdges(objs, erase.removed).map((o) => o.id)]);
      objs = sortZ([...objs.filter((o) => !gone.has(o.id)), ...erase.added.values()]);
    }
    if (editing && !editing.isNew) objs = objs.filter((o) => o.id !== editing.object.id);
    if (codeEdit && !codeEdit.isNew) objs = objs.filter((o) => o.id !== codeEdit.object.id);
    // A rotation in progress is shown by drawing the rotated objects directly (cheap: the
    // stroke outlines are cached by their points, which rotation keeps).
    const rot = preview?.rotate;
    if (rot) objs = objs.map((o) => (preview.ids.has(o.id) ? rotateObject(o, rot.centre, rot.angle) : o));
    return objs;
  }, [page.objects, erase, editing, codeEdit, preview]);

  // What connectors attach to, with any move/resize preview applied so they follow live.
  const edgeById = useMemo(() => {
    if (!preview) return byId;
    const map = new Map(byId);
    for (const id of preview.ids) {
      const o = byId.get(id);
      if (o) map.set(id, transformObject(o, preview.affine));
    }
    return map;
  }, [byId, preview]);

  // Selection outlines for the interaction layer, with any move/resize preview applied.
  const overlayRef = useRef<{ boxes: Bounds[]; group: Bounds | null; marquee: Bounds | null; rotatable: boolean }>({
    boxes: [], group: null, marquee: null, rotatable: false,
  });
  useEffect(() => {
    const rot = preview?.rotate;
    const boxes = liveSelected.map((id) => {
      const o = byId.get(id)!;
      if (rot && preview.ids.has(id)) return objectBounds(rotateObject(o, rot.centre, rot.angle), byId);
      const b = objectBounds(o, byId);
      if (!preview?.ids.has(id)) return b;
      const a = preview.affine;
      return { x: b.x * a.sx + a.tx, y: b.y * a.sy + a.ty, width: b.width * a.sx, height: b.height * a.sy };
    });
    const rotatable =
      activeTool === 'select' && !readOnly && liveSelected.length > 0 && liveSelected.every((id) => { const o = byId.get(id)!; return canRotate(o) && !o.locked; });
    overlayRef.current = { boxes, group: unionBounds(boxes), marquee, rotatable };
    uiLayerRef.current?.batchDraw();
  });

  const textEditor = (() => {
    if (!editing) return null;
    const v = editorViewport;
    const o = editing.object;
    const pos = worldToScreen(v, o);
    const lines = editing.value.split('\n');
    const fontPx = o.fontSize * v.scale;
    const longest = Math.max(1, ...lines.map((l) => l.length));
    return (
      <textarea
        autoFocus
        aria-label="Text"
        value={editing.value}
        spellCheck={false}
        onChange={(e) => {
          const next = { ...editing, value: e.target.value };
          editingRef.current = next;
          setEditing(next);
        }}
        onBlur={commitTextEdit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            commitTextEdit();
          }
        }}
        style={{
          position: 'absolute',
          left: pos.x,
          top: pos.y,
          width: `calc(${longest + 2}ch * ${fontPx / 16})`,
          minWidth: fontPx * 2,
          height: lines.length * fontPx * TEXT_LINE_HEIGHT + 4,
          font: `${fontPx}px ${fonts.sans}`,
          lineHeight: TEXT_LINE_HEIGHT,
          color: o.color,
          background: 'transparent',
          border: 'none',
          outline: `1px dashed ${SELECTION}`,
          outlineOffset: 4,
          padding: 0,
          margin: 0,
          resize: 'none',
          overflow: 'hidden',
          whiteSpace: 'pre',
          zIndex: 2,
        }}
      />
    );
  })();

  return (
    <div
      ref={wrapRef}
      className="studio-canvas"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        overscrollBehavior: 'none',
      }}
    >
      {size.width > 0 && size.height > 0 && (
        <Stage ref={stageRef} width={size.width} height={size.height} listening={false}>
          <Layer listening={false}>
            {displayed.map((o) => (
              <ObjectNode
                key={o.id}
                object={o}
                byId={isEdge(o) ? edgeById : undefined}
                fonts={fonts}
                preview={preview && !preview.rotate && preview.ids.has(o.id) ? preview.affine : undefined}
              />
            ))}
          </Layer>
          <Layer ref={liveLayerRef} listening={false}>
            <Shape
              perfectDrawEnabled={false}
              sceneFunc={(context) => {
                const ctx = context._context;
                for (const s of [pendingRef.current, liveRef.current]) {
                  if (!s || s.points.length === 0) continue;
                  ctx.save();
                  ctx.translate(s.x, s.y);
                  ctx.globalAlpha *= s.opacity;
                  // The live stroke changes every frame, so its outline isn't cached.
                  const path = s === liveRef.current ? new Path2D(strokePath(s, false)) : strokePath2D(s);
                  paintStroke(ctx, s, path);
                  ctx.restore();
                }
              }}
            />
            {draft && <ObjectNode object={draft} fonts={fonts} />}
          </Layer>
          <Layer ref={uiLayerRef} listening={false}>
            <Shape
              perfectDrawEnabled={false}
              sceneFunc={(context) => {
                const ctx = context._context;
                const k = 1 / viewportRef.current.scale;
                const { boxes, group, marquee: box, rotatable } = overlayRef.current;
                const { activeTool, toolSettings } = propsRef.current;

                // Selection: a thin outline per object, and handles around the whole group.
                ctx.strokeStyle = SELECTION;
                if (boxes.length > 1) {
                  ctx.lineWidth = k;
                  ctx.setLineDash([4 * k, 3 * k]);
                  for (const b of boxes) ctx.strokeRect(b.x, b.y, b.width, b.height);
                  ctx.setLineDash([]);
                }
                if (group) {
                  const pad = 4 * k;
                  const g = { x: group.x - pad, y: group.y - pad, w: group.width + pad * 2, h: group.height + pad * 2 };
                  ctx.lineWidth = 1.5 * k;
                  ctx.strokeRect(g.x, g.y, g.w, g.h);
                  const hs = 8 * k;
                  ctx.fillStyle = '#ffffff';
                  for (const [cx, cy] of [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]]) {
                    ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
                    ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
                  }
                  if (rotatable) {
                    // Rotation handle: a round knob above the top edge.
                    const rx = g.x + g.w / 2, ry = g.y - ROTATE_HANDLE_OFFSET * k;
                    ctx.beginPath();
                    ctx.moveTo(rx, g.y);
                    ctx.lineTo(rx, ry + 5 * k);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.arc(rx, ry, 5 * k, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                  }
                }
                if (box) {
                  ctx.fillStyle = 'rgba(36, 80, 214, 0.07)';
                  ctx.fillRect(box.x, box.y, box.width, box.height);
                  ctx.lineWidth = k;
                  ctx.strokeRect(box.x, box.y, box.width, box.height);
                }

                // Connector being dragged out from a flowchart step or data-structure node.
                const link = connectRef.current;
                if (link) {
                  if (link.target) {
                    ctx.lineWidth = 2 * k;
                    ctx.strokeStyle = SELECTION;
                    ctx.strokeRect(link.target.x - 4 * k, link.target.y - 4 * k, link.target.width + 8 * k, link.target.height + 8 * k);
                  }
                  ctx.strokeStyle = SELECTION;
                  ctx.lineWidth = 2 * k;
                  ctx.setLineDash([6 * k, 4 * k]);
                  ctx.beginPath();
                  ctx.moveTo(link.from.x, link.from.y);
                  ctx.lineTo(link.to.x, link.to.y);
                  ctx.stroke();
                  ctx.setLineDash([]);
                  ctx.beginPath();
                  ctx.arc(link.to.x, link.to.y, 4 * k, 0, Math.PI * 2);
                  ctx.fillStyle = SELECTION;
                  ctx.fill();
                }

                // Laser: a glowing trail that fades out.
                const now = performance.now();
                const trail = laserRef.current;
                if (trail.length > 1) {
                  ctx.lineCap = 'round';
                  ctx.lineJoin = 'round';
                  ctx.shadowColor = LASER;
                  ctx.shadowBlur = 10;
                  for (let i = 1; i < trail.length; i++) {
                    const age = (now - trail[i].t) / LASER_FADE_MS;
                    if (age >= 1) continue;
                    ctx.strokeStyle = LASER;
                    ctx.globalAlpha = 1 - age;
                    ctx.lineWidth = 4 * k * (1 - age * 0.6);
                    ctx.beginPath();
                    ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
                    ctx.lineTo(trail[i].x, trail[i].y);
                    ctx.stroke();
                  }
                  ctx.globalAlpha = 1;
                  ctx.shadowBlur = 0;
                }

                // Tool cursors drawn on the canvas: eraser circle, laser dot.
                const c = cursorWorldRef.current;
                if (c && activeTool === 'eraser') {
                  ctx.beginPath();
                  ctx.arc(c.x, c.y, (Math.max(2, toolSettings.size / 2)) * k, 0, Math.PI * 2);
                  ctx.fillStyle = 'rgba(255,255,255,0.6)';
                  ctx.fill();
                  ctx.lineWidth = k;
                  ctx.strokeStyle = '#55555c';
                  ctx.stroke();
                } else if (c && activeTool === 'laser') {
                  ctx.beginPath();
                  ctx.arc(c.x, c.y, 4 * k, 0, Math.PI * 2);
                  ctx.fillStyle = LASER;
                  ctx.shadowColor = LASER;
                  ctx.shadowBlur = 8;
                  ctx.fill();
                  ctx.shadowBlur = 0;
                }
              }}
            />
          </Layer>
        </Stage>
      )}
      {textEditor}
      {codeEdit && (() => {
        const v = editorViewport;
        const o = codeEdit.object;
        const pos = worldToScreen(v, o);
        return (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: pos.x,
              top: pos.y,
              width: Math.max(o.width * v.scale, 360),
              height: Math.max(o.height * v.scale, 160),
              zIndex: 3,
              borderRadius: 10,
              overflow: 'hidden',
              border: `1.5px solid ${SELECTION}`,
              boxShadow: '0 8px 28px rgba(20,33,61,.18)',
              background: o.theme === 'dark' ? '#1e1e1e' : '#fff',
            }}
          >
            <CodeBlockEditor
              value={codeEdit.value}
              language={o.language}
              theme={o.theme}
              fontSize={Math.max(11, o.fontSize * v.scale)}
              fontFamily={fonts.mono}
              onChange={onCodeChange}
              onDone={commitCodeEdit}
            />
          </div>
        );
      })()}
      {labelEdit && (() => {
        const v = editorViewport;
        const b = objectBounds(labelEdit, byId);
        const anchor = worldToScreen(v, { x: b.x, y: b.y + b.height });
        const fields: LabelField[] =
          labelEdit.type === 'dsNode'
            ? [
                ['arrayCell', 'stack', 'queue'].includes(labelEdit.kind)
                  ? { key: 'values', label: 'Values', value: labelEdit.values.join(', '), hint: 'Separate values with commas' }
                  : { key: 'values', label: 'Value', value: labelEdit.values[0] ?? '' },
                {
                  key: 'label',
                  label: labelEdit.kind === 'stack' ? 'Top label' : 'Pointer name',
                  value: labelEdit.label,
                  placeholder: labelEdit.kind === 'stack' ? 'top' : 'e.g. head',
                },
              ]
            : [{
                key: 'label',
                label: labelEdit.type === 'flowNode' ? 'Text' : 'Label',
                value: labelEdit.label,
                multiline: labelEdit.type === 'flowNode',
                placeholder: labelEdit.type === 'flowNode' ? '' : 'e.g. Yes / No',
              }];
        return (
          <LabelEditor
            key={labelEdit.id}
            title={labelEdit.type === 'dsNode' ? 'Edit node' : labelEdit.type === 'flowNode' ? 'Edit step' : 'Edit connector'}
            fields={fields}
            left={Math.max(8, anchor.x)}
            top={anchor.y + 10}
            onSave={saveLabel}
            onCancel={() => setLabelEdit(null)}
          />
        );
      })()}
    </div>
  );
}
