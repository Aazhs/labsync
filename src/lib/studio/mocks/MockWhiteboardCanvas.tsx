'use client';

// Mock of Person A's WhiteboardCanvas (S3). It honours the agreed props so the
// workspace, autosave, presentation and export can be built and used end to end.
// It supports pen, pencil, highlighter, object eraser, simple shapes, text, laser,
// select/move and pan/zoom. Person A's Konva canvas replaces it via host.ts.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  newId,
  objectBounds,
  type CanvasObject,
  type ShapeObject,
  type StrokeObject,
  type StrokePoint,
  type TextObject,
  type ToolId,
  type WhiteboardCanvasProps,
} from '../model';
import { objectsSvg, strokePath } from './pageSvg';

type Drag =
  | { kind: 'pan'; startX: number; startY: number; vx: number; vy: number }
  | { kind: 'stroke'; stroke: StrokeObject }
  | { kind: 'shape'; shape: ShapeObject; ox: number; oy: number }
  | { kind: 'erase'; removed: Set<string> }
  | { kind: 'move'; startX: number; startY: number; originals: CanvasObject[]; dx: number; dy: number }
  | { kind: 'laser' };

interface TextDraft { id: string; x: number; y: number; text: string; existing?: TextObject }

const LASER_FADE_MS = 700;

function hitTest(objects: CanvasObject[], x: number, y: number, pad = 4): CanvasObject | null {
  const sorted = [...objects].sort((a, b) => b.z - a.z);
  for (const o of sorted) {
    if (o.type === 'flowEdge' || o.type === 'dsEdge') continue;
    const b = objectBounds(o);
    if (x >= b.x - pad && x <= b.x + b.width + pad && y >= b.y - pad && y <= b.y + b.height + pad) {
      if (o.type === 'stroke') {
        const r = o.size / 2 + pad;
        if (!o.points.some(([px, py]) => Math.hypot(o.x + px - x, o.y + py - y) <= r)) continue;
      }
      return o;
    }
  }
  return null;
}

export default function MockWhiteboardCanvas(props: WhiteboardCanvasProps) {
  const {
    page, activeTool, toolSettings, viewport, readOnly, allowedTools = [],
    onCommand, onViewportChange, onEditObject, selection = [], onSelectionChange, onPlace, onLiveStroke,
  } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  // Render from a snapshot of the drag; handlers mutate dragRef between frames.
  const [drag, setDrag] = useState<Drag | null>(null);
  const rerender = () => setDrag(dragRef.current ? { ...dragRef.current } : null);
  const [laser, setLaser] = useState<{ x: number; y: number; t: number }[]>([]);
  const [now, setNow] = useState(0);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const tool: ToolId = readOnly && !allowedTools.includes(activeTool) ? 'pan' : activeTool;
  const zIndexTop = useMemo(() => page.objects.reduce((m, o) => Math.max(m, o.z), 0), [page.objects]);
  const markup = useMemo(() => objectsSvg(page), [page]);

  const toPage = (clientX: number, clientY: number) => {
    const r = rootRef.current!.getBoundingClientRect();
    const v = latest.current.viewport;
    return { x: (clientX - r.left - v.x) / v.scale, y: (clientY - r.top - v.y) / v.scale };
  };

  // Wheel: Ctrl/Cmd (or pinch) zooms around the pointer; otherwise scrolls.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = latest.current.viewport;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.0015)));
        const k = scale / v.scale;
        latest.current.onViewportChange({ scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
      } else {
        latest.current.onViewportChange({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Focus a new text box after the click that opened it has finished.
  const draftId = textDraft?.id;
  useEffect(() => {
    if (!draftId) return;
    const t = setTimeout(() => textRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [draftId]);

  // Fade the laser trail.
  useEffect(() => {
    if (!laser.length) return;
    const id = requestAnimationFrame(() => {
      const t = performance.now();
      setNow(t);
      setLaser((pts) => pts.filter((p) => t - p.t < LASER_FADE_MS));
    });
    return () => cancelAnimationFrame(id);
  }, [laser]);

  const commitText = (draft: TextDraft | null) => {
    setTextDraft(null);
    if (!draft) return;
    const text = draft.text.replace(/\s+$/, '');
    const fontSize = draft.existing?.fontSize ?? Math.max(12, toolSettings.size);
    const width = Math.max(40, ...text.split('\n').map((l) => l.length * fontSize * 0.56));
    if (draft.existing) {
      if (!text) onCommand({ kind: 'remove', pageId: page.id, before: draft.existing, after: null });
      else if (text !== draft.existing.text)
        onCommand({ kind: 'update', pageId: page.id, before: draft.existing, after: { ...draft.existing, text, width } });
      return;
    }
    if (!text) return;
    onCommand({
      kind: 'add', pageId: page.id, before: null,
      after: {
        id: draft.id, type: 'text', x: draft.x, y: draft.y, rotation: 0, z: zIndexTop + 1, locked: false,
        text, width, fontSize, color: toolSettings.color,
      },
    });
  };

  const eraseAt = (x: number, y: number, removed: Set<string>) => {
    const r = toolSettings.size / 2 / viewport.scale + 2;
    const live = page.objects.filter((o) => !removed.has(o.id) && !o.locked);
    const hit = hitTest(live, x, y, r);
    if (!hit) return;
    removed.add(hit.id);
    onCommand({ kind: 'remove', pageId: page.id, before: hit, after: null });
    // Connectors attached to an erased node go with it.
    for (const o of live)
      if ((o.type === 'flowEdge' || o.type === 'dsEdge') && (o.from === hit.id || o.to === hit.id) && !removed.has(o.id)) {
        removed.add(o.id);
        onCommand({ kind: 'remove', pageId: page.id, before: o, after: null });
      }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (textDraft) return; // blur of the text box commits it first
    if (e.button !== 0 && e.button !== 1) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toPage(e.clientX, e.clientY);
    const t = e.button === 1 ? 'pan' : tool;

    switch (t) {
      case 'pan':
        dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, vx: viewport.x, vy: viewport.y };
        break;
      case 'pen':
      case 'pencil':
      case 'highlighter': {
        const stroke: StrokeObject = {
          id: newId('stroke'), type: 'stroke', x: p.x, y: p.y, rotation: 0, z: zIndexTop + 1, locked: false,
          points: [[0, 0, e.pressure || 0.5]], tool: t, color: toolSettings.color, size: toolSettings.size,
          opacity: toolSettings.opacity, preset: toolSettings.preset,
        };
        dragRef.current = { kind: 'stroke', stroke };
        onLiveStroke?.(stroke);
        break;
      }
      case 'eraser': {
        const removed = new Set<string>();
        dragRef.current = { kind: 'erase', removed };
        eraseAt(p.x, p.y, removed);
        break;
      }
      case 'shape': {
        const shape: ShapeObject = {
          id: newId('shape'), type: 'shape', x: p.x, y: p.y, rotation: 0, z: zIndexTop + 1, locked: false,
          shape: toolSettings.shape, width: 0, height: 0, stroke: toolSettings.color,
          fill: toolSettings.fill, strokeWidth: toolSettings.outline ? toolSettings.size : 0, opacity: toolSettings.opacity,
        };
        dragRef.current = { kind: 'shape', shape, ox: p.x, oy: p.y };
        break;
      }
      case 'text': {
        const hit = hitTest(page.objects, p.x, p.y);
        if (hit?.type === 'text' && !hit.locked) setTextDraft({ id: hit.id, x: hit.x, y: hit.y, text: hit.text, existing: hit });
        else setTextDraft({ id: newId('text'), x: p.x, y: p.y, text: '' });
        break;
      }
      case 'laser':
        dragRef.current = { kind: 'laser' };
        setLaser((pts) => [...pts, { ...p, t: performance.now() }]);
        break;
      case 'equation':
        onPlace?.('equation', p);
        break;
      case 'select': {
        const hit = hitTest(page.objects, p.x, p.y);
        if (!hit) {
          onSelectionChange?.([]);
          dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, vx: viewport.x, vy: viewport.y };
          break;
        }
        let ids = selection.includes(hit.id) ? selection : [hit.id];
        if (e.shiftKey) ids = selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id];
        onSelectionChange?.(ids);
        const originals = page.objects.filter((o) => ids.includes(o.id) && !o.locked);
        dragRef.current = { kind: 'move', startX: p.x, startY: p.y, originals, dx: 0, dy: 0 };
        break;
      }
    }
    rerender();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = toPage(e.clientX, e.clientY);
    switch (d.kind) {
      case 'pan':
        onViewportChange({ ...viewport, x: d.vx + e.clientX - d.startX, y: d.vy + e.clientY - d.startY });
        return;
      case 'stroke': {
        const events = (e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) as PointerEvent[];
        const pts: StrokePoint[] = events.map((ev) => {
          const q = toPage(ev.clientX, ev.clientY);
          return [q.x - d.stroke.x, q.y - d.stroke.y, ev.pressure || 0.5];
        });
        d.stroke = { ...d.stroke, points: [...d.stroke.points, ...pts] };
        onLiveStroke?.(d.stroke);
        break;
      }
      case 'shape': {
        const free = d.shape.shape === 'line' || d.shape.shape === 'arrow';
        const x = free ? d.ox : Math.min(d.ox, p.x), y = free ? d.oy : Math.min(d.oy, p.y);
        const width = free ? p.x - d.ox : Math.abs(p.x - d.ox), height = free ? p.y - d.oy : Math.abs(p.y - d.oy);
        d.shape = { ...d.shape, x, y, width, height };
        break;
      }
      case 'erase':
        eraseAt(p.x, p.y, d.removed);
        return;
      case 'move':
        d.dx = p.x - d.startX;
        d.dy = p.y - d.startY;
        break;
      case 'laser':
        setLaser((pts) => [...pts, { ...p, t: performance.now() }]);
        return;
    }
    rerender();
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.kind === 'stroke') {
      onLiveStroke?.(null);
      onCommand({ kind: 'add', pageId: page.id, before: null, after: d.stroke });
    } else if (d.kind === 'shape') {
      if (Math.hypot(d.shape.width, d.shape.height) > 4) onCommand({ kind: 'add', pageId: page.id, before: null, after: d.shape });
    } else if (d.kind === 'move' && (d.dx || d.dy)) {
      for (const o of d.originals)
        onCommand({ kind: 'update', pageId: page.id, before: o, after: { ...o, x: o.x + d.dx, y: o.y + d.dy } as CanvasObject });
    }
    rerender();
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (readOnly) return;
    const p = toPage(e.clientX, e.clientY);
    const hit = hitTest(page.objects, p.x, p.y);
    if (!hit || hit.locked) return;
    if (hit.type === 'text') setTextDraft({ id: hit.id, x: hit.x, y: hit.y, text: hit.text, existing: hit });
    else onEditObject?.(hit);
  };

  const d = drag;
  const moving = d?.kind === 'move' ? d : null;
  const movingIds = new Set(moving?.originals.map((o) => o.id));
  const cursor =
    tool === 'pan' ? (d?.kind === 'pan' ? 'grabbing' : 'grab')
      : tool === 'select' ? 'default'
        : tool === 'text' ? 'text'
          : tool === 'laser' ? 'none'
            : 'crosshair';

  return (
    <div
      ref={rootRef}
      className="studio-mock-canvas"
      style={{ position: 'absolute', inset: 0, cursor, touchAction: 'none', overflow: 'hidden' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      data-testid="whiteboard-canvas"
    >
      <svg width="100%" height="100%" style={{ display: 'block' }} aria-label={`Page: ${page.title}`} role="img">
        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
          <rect
            x={0} y={0} width={PAGE_WIDTH} height={PAGE_HEIGHT} fill="none"
            stroke="rgba(27, 42, 74, 0.18)" strokeWidth={1 / viewport.scale} strokeDasharray={`${6 / viewport.scale}`}
          />
          {moving ? (
            <>
              <g dangerouslySetInnerHTML={{ __html: objectsSvg({ ...page, objects: page.objects.filter((o) => !movingIds.has(o.id)) }) }} />
              <g transform={`translate(${moving.dx} ${moving.dy})`} opacity={0.85}
                dangerouslySetInnerHTML={{ __html: objectsSvg({ ...page, objects: page.objects.filter((o) => movingIds.has(o.id)) }) }} />
            </>
          ) : (
            <g dangerouslySetInnerHTML={{ __html: markup }} />
          )}
          {d?.kind === 'stroke' && (
            <path
              d={strokePath(d.stroke)} transform={`translate(${d.stroke.x} ${d.stroke.y})`}
              fill={d.stroke.color} fillOpacity={d.stroke.opacity}
              style={d.stroke.tool === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined}
            />
          )}
          {d?.kind === 'shape' && (
            <g dangerouslySetInnerHTML={{ __html: objectsSvg({ ...page, objects: [d.shape] }) }} />
          )}
          {selection.map((id) => {
            const o = page.objects.find((x) => x.id === id);
            if (!o) return null;
            const b = objectBounds(o);
            const off = movingIds.has(id) && moving ? moving : { dx: 0, dy: 0 };
            return (
              <rect
                key={id} x={b.x - 6 + off.dx} y={b.y - 6 + off.dy} width={b.width + 12} height={b.height + 12}
                fill="none" stroke="#2450d6" strokeWidth={1.5 / viewport.scale} strokeDasharray={`${5 / viewport.scale}`}
              />
            );
          })}
          {laser.map((pt, i) => {
            const age = (now - pt.t) / LASER_FADE_MS;
            return (
              <circle key={i} cx={pt.x} cy={pt.y} r={(i === laser.length - 1 ? 9 : 6) / viewport.scale}
                fill={toolSettings.color} opacity={Math.max(0, 1 - age)} />
            );
          })}
        </g>
      </svg>
      {textDraft && (
        <textarea
          ref={textRef}
          className="studio-text-draft"
          aria-label="Text on the board"
          value={textDraft.text}
          onChange={(e) => setTextDraft({ ...textDraft, text: e.target.value })}
          onBlur={() => commitText(textDraft)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setTextDraft(null);
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitText(textDraft);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          placeholder="Type, then click away"
          style={{
            position: 'absolute',
            left: viewport.x + textDraft.x * viewport.scale,
            top: viewport.y + textDraft.y * viewport.scale,
            fontSize: (textDraft.existing?.fontSize ?? Math.max(12, toolSettings.size)) * viewport.scale,
            color: textDraft.existing?.color ?? toolSettings.color,
          }}
        />
      )}
    </div>
  );
}
