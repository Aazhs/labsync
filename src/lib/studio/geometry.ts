import { dsPointerOrigin, isCircular } from './dataStructures';
import { flowAnchors } from './flowchart';
import { codeLayout } from './highlight';
import {
  newId, type CanvasObject, type ConnectorEnd, type DataStructureEdgeObject, type FlowEdgeObject, type Point,
  type ShapeObject, type StrokeObject, type StrokePoint, type StylePatch,
} from './model';
import { normaliseStroke } from './strokes';

/**
 * Pure geometry for canvas objects: bounds, hit testing, moving, resizing, partial
 * erasing and restyling. Nothing here touches the DOM except through the optional
 * text measurer, so it is all unit-testable.
 */

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** p' = p * s + t, used to preview and apply moves and resizes. */
export interface Affine {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}

export const IDENTITY: Affine = { sx: 1, sy: 1, tx: 0, ty: 0 };
export const TEXT_LINE_HEIGHT = 1.25;

// ─── Text measuring (the canvas installs a real measurer in the browser) ────

type TextMeasurer = (text: string, fontSize: number) => number;
let measureText: TextMeasurer = (text, fontSize) => text.length * fontSize * 0.55;

export function setTextMeasurer(fn: TextMeasurer): void {
  measureText = fn;
}

export function textSize(text: string, fontSize: number): { width: number; height: number } {
  const lines = text.split('\n');
  const width = Math.max(fontSize * 0.5, ...lines.map((l) => measureText(l, fontSize)));
  return { width, height: lines.length * fontSize * TEXT_LINE_HEIGHT };
}

// ─── Bounds ─────────────────────────────────────────────────────────────────

const strokeBoundsCache = new WeakMap<StrokeObject, Bounds>();

function strokeBounds(s: StrokeObject): Bounds {
  let b = strokeBoundsCache.get(s);
  if (!b) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of s.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (minX === Infinity) minX = minY = maxX = maxY = 0;
    const pad = s.size / 2;
    b = { x: s.x + minX - pad, y: s.y + minY - pad, width: maxX - minX + s.size, height: maxY - minY + s.size };
    strokeBoundsCache.set(s, b);
  }
  return b;
}

export function connectorPoint(end: ConnectorEnd, byId?: Map<string, CanvasObject>): Point | null {
  if ('point' in end) return end.point;
  const target = byId?.get(end.objectId);
  if (!target) return null;
  const b = objectBounds(target, byId);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export type EdgeObject = FlowEdgeObject | DataStructureEdgeObject;

export function isEdge(o: CanvasObject): o is EdgeObject {
  return o.type === 'flowEdge' || o.type === 'dsEdge';
}

/** Objects an edge can attach to. */
export function isConnectable(o: CanvasObject): boolean {
  return !isEdge(o) && o.type !== 'stroke';
}

/** Where a line from the object's centre towards `toward` leaves the object. */
export function boundaryToward(o: CanvasObject, toward: Point): Point {
  const b = objectBounds(o);
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  if (o.type === 'dsNode' && isCircular(o.kind)) {
    const r = Math.min(b.width, b.height) / 2;
    const len = Math.hypot(dx, dy);
    return { x: c.x + (dx / len) * r, y: c.y + (dy / len) * r };
  }
  const t = Math.min(dx !== 0 ? b.width / 2 / Math.abs(dx) : Infinity, dy !== 0 ? b.height / 2 / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

function centreOf(end: ConnectorEnd, byId?: Map<string, CanvasObject>): Point | null {
  return connectorPoint(end, byId);
}

export interface EdgeGeometry {
  from: Point;
  to: Point;
  /** True when the edge starts at a list node's pointer box (drawn with a dot). */
  fromPointer: boolean;
}

/**
 * Resolved end points of a connector. Flowchart steps use their nearest pair of
 * connection points; a linked-list node's outgoing pointer starts in its "next" box;
 * anything else is cut at the object's outline.
 */
export function edgeEndpoints(edge: EdgeObject, byId?: Map<string, CanvasObject>): EdgeGeometry | null {
  const objOf = (end: ConnectorEnd) => ('objectId' in end ? byId?.get(end.objectId) ?? null : null);
  const a = objOf(edge.from);
  const b = objOf(edge.to);
  if (('objectId' in edge.from && !a) || ('objectId' in edge.to && !b)) return null;
  const ca = centreOf(edge.from, byId);
  const cb = centreOf(edge.to, byId);
  if (!ca || !cb) return null;

  const pointerStart = a?.type === 'dsNode' ? dsPointerOrigin(a) : null;
  const candidates = (o: CanvasObject | null, own: Point, other: Point, isFrom: boolean): Point[] => {
    if (!o) return [own];
    if (isFrom && pointerStart) return [pointerStart];
    if (o.type === 'flowNode') return flowAnchors(o);
    return [boundaryToward(o, other)];
  };
  const fromC = candidates(a, ca, pointerStart ?? cb, true);
  const toC = candidates(b, cb, pointerStart ?? ca, false);
  let best: EdgeGeometry | null = null;
  let bestD = Infinity;
  for (const f of fromC) {
    for (const t of toC) {
      const d = Math.hypot(f.x - t.x, f.y - t.y);
      if (d < bestD) {
        bestD = d;
        best = { from: f, to: t, fromPointer: !!pointerStart };
      }
    }
  }
  return best;
}

/** Edges attached to any of the given object ids (removed along with them). */
export function connectedEdges(objects: CanvasObject[], ids: Set<string>): EdgeObject[] {
  return objects.filter(
    (o): o is EdgeObject =>
      isEdge(o) && !ids.has(o.id) &&
      (('objectId' in o.from && ids.has(o.from.objectId)) || ('objectId' in o.to && ids.has(o.to.objectId))),
  );
}

// ─── Rotation ───────────────────────────────────────────────────────────────

/** Rotates `p` around `c` by `deg` degrees (clockwise on screen, like Konva). */
export function rotatePoint(p: Point, c: Point, deg: number): Point {
  if (!deg) return { x: p.x, y: p.y };
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/**
 * Objects that can be rotated. Flowchart steps, data-structure pieces and connectors
 * stay upright so connectors keep meeting their sides cleanly.
 */
export function canRotate(o: CanvasObject): boolean {
  return o.type === 'stroke' || o.type === 'shape' || o.type === 'text' || o.type === 'code' || o.type === 'equation';
}

/** Rotates an object rigidly around `c`: its origin moves and its own rotation grows. */
export function rotateObject<T extends CanvasObject>(o: T, c: Point, deg: number): T {
  if (!deg || !canRotate(o)) return o;
  const origin = rotatePoint(o, c, deg);
  const rotation = (((o.rotation + deg) % 360) + 360) % 360;
  return { ...o, x: origin.x, y: origin.y, rotation: Math.abs(rotation - 360) < 1e-9 ? 0 : rotation };
}

/** Axis-aligned bounds, including rotation (the box around the rotated object). */
export function objectBounds(o: CanvasObject, byId?: Map<string, CanvasObject>): Bounds {
  const b = localBounds(o, byId);
  if (!o.rotation || isEdge(o)) return b;
  const c = { x: o.x, y: o.y };
  const pts = [
    { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height },
  ].map((p) => rotatePoint(p, c, o.rotation));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Bounds ignoring rotation (the object's own frame, in world units). */
function localBounds(o: CanvasObject, byId?: Map<string, CanvasObject>): Bounds {
  switch (o.type) {
    case 'stroke':
      return strokeBounds(o);
    case 'shape': {
      const pad = o.strokeWidth / 2;
      const x = Math.min(o.x, o.x + o.width);
      const y = Math.min(o.y, o.y + o.height);
      return { x: x - pad, y: y - pad, width: Math.abs(o.width) + o.strokeWidth, height: Math.abs(o.height) + o.strokeWidth };
    }
    case 'text': {
      const size = textSize(o.text, o.fontSize);
      return { x: o.x, y: o.y, width: o.width ?? size.width, height: size.height };
    }
    case 'flowEdge':
    case 'dsEdge': {
      const g = edgeEndpoints(o, byId);
      const a = g?.from ?? { x: o.x, y: o.y };
      const b = g?.to ?? a;
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
    }
    default:
      return { x: o.x, y: o.y, width: o.width, height: o.height };
  }
}

export function unionBounds(list: Bounds[]): Bounds | null {
  if (list.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of list) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function containsBounds(outer: Bounds, inner: Bounds): boolean {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

export function intersectsBounds(a: Bounds, b: Bounds): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

export function normaliseRect(a: Point, b: Point): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

// ─── Hit testing ────────────────────────────────────────────────────────────

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distanceToPolygonEdge(p: Point, pts: Point[]): number {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) d = Math.min(d, distanceToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  return d;
}

function insidePolygon(p: Point, pts: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Outline polygon of a closed shape, in world coordinates. */
export function shapePolygon(o: ShapeObject): Point[] {
  const { x, y, width: w, height: h } = o;
  switch (o.shape) {
    case 'triangle':
      return [{ x: x + w / 2, y }, { x: x + w, y: y + h }, { x, y: y + h }];
    case 'diamond':
      return [{ x: x + w / 2, y }, { x: x + w, y: y + h / 2 }, { x: x + w / 2, y: y + h }, { x, y: y + h / 2 }];
    default:
      return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  }
}

function hitShape(o: ShapeObject, p: Point, tol: number): boolean {
  const edge = o.strokeWidth / 2 + tol;
  if (o.shape === 'line' || o.shape === 'arrow') {
    return distanceToSegment(p, { x: o.x, y: o.y }, { x: o.x + o.width, y: o.y + o.height }) <= edge;
  }
  if (o.shape === 'ellipse') {
    const rx = Math.abs(o.width) / 2, ry = Math.abs(o.height) / 2;
    const cx = o.x + o.width / 2, cy = o.y + o.height / 2;
    if (rx < 1e-6 || ry < 1e-6) return Math.hypot(p.x - cx, p.y - cy) <= edge;
    const n = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
    if (o.fill && n <= 1) return true;
    return Math.abs(n - 1) * Math.min(rx, ry) <= edge;
  }
  const poly = shapePolygon(o);
  return (o.fill !== null && insidePolygon(p, poly)) || distanceToPolygonEdge(p, poly) <= edge;
}

function hitStroke(s: StrokeObject, p: Point, tol: number): boolean {
  const b = strokeBounds(s);
  const reach = s.size / 2 + tol;
  if (p.x < b.x - tol || p.y < b.y - tol || p.x > b.x + b.width + tol || p.y > b.y + b.height + tol) return false;
  const local = { x: p.x - s.x, y: p.y - s.y };
  const pts = s.points;
  if (pts.length === 1) return Math.hypot(local.x - pts[0][0], local.y - pts[0][1]) <= reach;
  for (let i = 1; i < pts.length; i++) {
    if (distanceToSegment(local, { x: pts[i - 1][0], y: pts[i - 1][1] }, { x: pts[i][0], y: pts[i][1] }) <= reach) return true;
  }
  return false;
}

/** True when `p` (world) touches the object. `tol` is extra reach in world units. */
export function hitTest(o: CanvasObject, p: Point, tol: number, byId?: Map<string, CanvasObject>): boolean {
  if (o.type === 'flowEdge' || o.type === 'dsEdge') {
    const g = edgeEndpoints(o, byId);
    return !!g && distanceToSegment(p, g.from, g.to) <= 3 + tol;
  }
  // Test in the object's own (unrotated) frame.
  if (o.rotation) p = rotatePoint(p, o, -o.rotation);
  if (o.type === 'stroke') return hitStroke(o, p, tol);
  if (o.type === 'shape') return hitShape(o, p, tol);
  const b = localBounds(o, byId);
  return p.x >= b.x - tol && p.y >= b.y - tol && p.x <= b.x + b.width + tol && p.y <= b.y + b.height + tol;
}

/** The topmost object under `p`, skipping locked objects. */
export function topmostAt(objects: CanvasObject[], p: Point, tol: number, byId?: Map<string, CanvasObject>): CanvasObject | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (!o.locked && hitTest(o, p, tol, byId)) return o;
  }
  return null;
}

// ─── Transforms ─────────────────────────────────────────────────────────────

export function applyAffine(a: Affine, p: Point): Point {
  return { x: p.x * a.sx + a.tx, y: p.y * a.sy + a.ty };
}

export function translation(dx: number, dy: number): Affine {
  return { sx: 1, sy: 1, tx: dx, ty: dy };
}

/** The affine that maps `from` onto `to`. */
export function boundsToBounds(from: Bounds, to: Bounds): Affine {
  const sx = from.width > 1e-6 ? to.width / from.width : 1;
  const sy = from.height > 1e-6 ? to.height / from.height : 1;
  return { sx, sy, tx: to.x - from.x * sx, ty: to.y - from.y * sy };
}

function mapEnd(end: ConnectorEnd, a: Affine): ConnectorEnd {
  return 'point' in end ? { point: applyAffine(a, end.point) } : end;
}

/** Moves / scales an object. Stroke widths and border widths are kept. */
export function transformObject<T extends CanvasObject>(o: T, a: Affine): T {
  const origin = applyAffine(a, o);
  const moved = { ...o, x: origin.x, y: origin.y };
  if (a.sx === 1 && a.sy === 1) {
    if (o.type === 'flowEdge' || o.type === 'dsEdge') {
      return { ...moved, from: mapEnd(o.from, a), to: mapEnd(o.to, a) } as T;
    }
    return moved as T;
  }
  switch (o.type) {
    case 'stroke':
      return { ...moved, points: o.points.map(([x, y, p]) => [x * a.sx, y * a.sy, p] as StrokePoint) } as T;
    case 'text':
      return { ...moved, fontSize: Math.max(4, o.fontSize * Math.sqrt(a.sx * a.sy)), width: o.width === null ? null : o.width * a.sx } as T;
    case 'equation': {
      // Equations keep their proportions, like an image.
      const k = Math.sqrt(Math.abs(a.sx * a.sy));
      return { ...moved, width: Math.max(4, o.width * k), height: Math.max(4, o.height * k) } as T;
    }
    case 'code': {
      // Code keeps its proportions: the font scales and the box re-fits the code.
      const fontSize = Math.max(6, o.fontSize * Math.sqrt(a.sx * a.sy));
      const layout = codeLayout(o.code, fontSize);
      return { ...moved, fontSize, width: layout.width, height: layout.height } as T;
    }
    case 'flowEdge':
    case 'dsEdge':
      return { ...moved, from: mapEnd(o.from, a), to: mapEnd(o.to, a) } as T;
    default:
      return { ...moved, width: o.width * a.sx, height: o.height * a.sy } as T;
  }
}

// ─── Partial erasing ────────────────────────────────────────────────────────

/**
 * Cuts the part of a stroke inside a circle. Returns null if the eraser missed, or the
 * remaining pieces (possibly none) as new strokes with fresh ids.
 */
export function eraseStroke(s: StrokeObject, centre: Point, radius: number): StrokeObject[] | null {
  const reach = radius + s.size / 2;
  const b = objectBounds(s);
  if (centre.x < b.x - radius || centre.y < b.y - radius || centre.x > b.x + b.width + radius || centre.y > b.y + b.height + radius) {
    return null;
  }
  // Work in world space, adding points along long segments so a fast line can't slip past the eraser.
  const step = Math.max(0.5, radius / 2);
  const dense: StrokePoint[] = [];
  // A rotated stroke is worked on in world space; its pieces come out with the rotation baked in.
  const rad = (s.rotation * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  s.points.forEach(([x, y, p], i) => {
    const wx = s.x + x * cos - y * sin, wy = s.y + x * sin + y * cos;
    if (i > 0) {
      const [px, py, pp] = dense[dense.length - 1];
      const n = Math.floor(Math.hypot(wx - px, wy - py) / step);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        dense.push([px + (wx - px) * t, py + (wy - py) * t, pp + (p - pp) * t]);
      }
    }
    dense.push([wx, wy, p]);
  });

  const inside = dense.map(([x, y]) => Math.hypot(x - centre.x, y - centre.y) <= reach);
  if (!inside.some(Boolean)) return null;

  const pieces: StrokeObject[] = [];
  let run: StrokePoint[] = [];
  const flush = () => {
    // A lone leftover point is erasing debris, not a dot the teacher made.
    if (run.length >= 2) pieces.push(normaliseStroke({ ...s, id: newId(), x: 0, y: 0, rotation: 0, points: run }));
    run = [];
  };
  dense.forEach((pt, i) => (inside[i] ? flush() : run.push(pt)));
  flush();
  return pieces;
}

// ─── Restyling and cloning ──────────────────────────────────────────────────

export function restyleObject<T extends CanvasObject>(o: T, patch: StylePatch): T {
  const has = (k: keyof StylePatch) => patch[k] !== undefined;
  switch (o.type) {
    case 'stroke':
      return {
        ...o,
        ...(has('color') && { color: patch.color! }),
        ...(has('size') && { size: patch.size! }),
        ...(has('opacity') && { opacity: patch.opacity! }),
      };
    case 'shape':
      return {
        ...o,
        ...(has('color') && { stroke: patch.color! }),
        ...(has('fill') && { fill: patch.fill! }),
        ...(has('size') && { strokeWidth: patch.size! }),
        ...(has('opacity') && { opacity: patch.opacity! }),
      };
    case 'text':
      return { ...o, ...(has('color') && { color: patch.color! }), ...(has('fontSize') && { fontSize: patch.fontSize! }) };
    case 'equation':
      return { ...o, ...(has('color') && { color: patch.color! }) };
    case 'code': {
      const fontSize = patch.fontSize ?? o.fontSize;
      const layout = codeLayout(o.code, fontSize);
      return {
        ...o,
        fontSize,
        width: layout.width,
        height: layout.height,
        ...(has('codeTheme') && { theme: patch.codeTheme! }),
        ...(has('codeLanguage') && { language: patch.codeLanguage! }),
      };
    }
    default:
      return o;
  }
}

/**
 * Copies objects with new ids (for duplicate and paste), moved by `a`. Connectors that
 * point at a copied object are re-pointed at the copy.
 */
export function cloneObjects(objects: CanvasObject[], a: Affine, firstZ: number): CanvasObject[] {
  const ids = new Map(objects.map((o) => [o.id, newId()]));
  const remap = (end: ConnectorEnd): ConnectorEnd =>
    'objectId' in end && ids.has(end.objectId) ? { objectId: ids.get(end.objectId)! } : end;
  return [...objects]
    .sort((x, y) => x.z - y.z)
    .map((o, i) => {
      const moved = transformObject(o, a);
      const copy = { ...moved, id: ids.get(o.id)!, z: firstZ + i, locked: false };
      if (copy.type === 'flowEdge' || copy.type === 'dsEdge') return { ...copy, from: remap(copy.from), to: remap(copy.to) };
      return copy;
    });
}

/** Snaps a vector to the nearest multiple of 15 degrees (Shift while drawing lines). */
export function snapAngle(dx: number, dy: number): Point {
  const len = Math.hypot(dx, dy);
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: Math.cos(angle) * len, y: Math.sin(angle) * len };
}
