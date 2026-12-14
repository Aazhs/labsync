import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { SmoothingPreset, StrokeObject, StrokePoint } from './model';

/**
 * Stroke geometry. Raw input points are stored; the filled outline is generated from
 * them with perfect-freehand whenever it is drawn, and cached by the renderer.
 */

export interface PresetOptions {
  /** How much the outline lags the pointer to stabilise it (0..1). */
  streamline: number;
  /** How much the outline's edges are softened (0..1). */
  smoothing: number;
  /** How much pressure changes the width (0..1). */
  thinning: number;
}

/**
 * Precise keeps symbols like `->`, `*` and `&` crisp; Smooth irons out shaky mouse
 * movement at the cost of a little lag. Balanced is the default.
 */
export const PRESETS: Record<SmoothingPreset, PresetOptions> = {
  precise: { streamline: 0.2, smoothing: 0.35, thinning: 0.45 },
  balanced: { streamline: 0.42, smoothing: 0.55, thinning: 0.55 },
  smooth: { streamline: 0.62, smoothing: 0.75, thinning: 0.6 },
};

export const PRESET_LABELS: Record<SmoothingPreset, string> = {
  precise: 'Precise',
  balanced: 'Balanced',
  smooth: 'Smooth',
};

/** Strokes whose points all lie within this distance (world units) are drawn as dots. */
const DOT_EXTENT = 0.75;

export type StrokeGeometryInput = Pick<StrokeObject, 'points' | 'pressure' | 'size' | 'preset'> & {
  tool?: StrokeObject['tool'];
};

export function freehandOptions(stroke: StrokeGeometryInput, complete: boolean): StrokeOptions {
  const preset = PRESETS[stroke.preset] ?? PRESETS.balanced;
  // A highlighter is a flat chisel: even width whatever the speed or pressure.
  const highlighter = stroke.tool === 'highlighter';
  // A pencil responds more to speed and pressure than a pen.
  const thinning = highlighter ? 0 : stroke.tool === 'pencil' ? Math.min(0.85, preset.thinning + 0.2) : preset.thinning;
  return {
    size: stroke.size,
    thinning,
    smoothing: highlighter ? Math.max(0.6, preset.smoothing) : preset.smoothing,
    streamline: highlighter ? Math.max(0.5, preset.streamline) : preset.streamline,
    simulatePressure: !highlighter && stroke.pressure === 'simulated',
    start: { cap: true, taper: 0 },
    end: { cap: true, taper: 0 },
    last: complete,
  };
}

export function isDot(points: StrokePoint[]): boolean {
  if (points.length === 0) return false;
  const [x0, y0] = points[0];
  return points.every(([x, y]) => Math.abs(x - x0) <= DOT_EXTENT && Math.abs(y - y0) <= DOT_EXTENT);
}

/** Polygon outline of a stroke, in the stroke's local coordinates. */
export function strokeOutline(stroke: StrokeGeometryInput, complete = true): number[][] {
  if (stroke.points.length === 0) return [];
  return getStroke(stroke.points, freehandOptions(stroke, complete));
}

const avg = (a: number, b: number) => (a + b) / 2;
const r = (n: number) => Math.round(n * 100) / 100;

/** SVG path data for an outline polygon, joined with quadratic curves through midpoints. */
export function outlineToSvgPath(outline: number[][]): string {
  const len = outline.length;
  if (len < 4) return '';
  let a = outline[0];
  let b = outline[1];
  const c = outline[2];
  let d = `M${r(a[0])},${r(a[1])} Q${r(b[0])},${r(b[1])} ${r(avg(b[0], c[0]))},${r(avg(b[1], c[1]))} T`;
  for (let i = 2; i < len - 1; i++) {
    a = outline[i];
    b = outline[i + 1];
    d += `${r(avg(a[0], b[0]))},${r(avg(a[1], b[1]))} `;
  }
  return d + 'Z';
}

/** SVG path for a dot: a circle at the first point with the stroke's width. */
export function dotPath(stroke: StrokeGeometryInput): string {
  const [x, y] = stroke.points[0];
  const rad = Math.max(0.5, stroke.size * 0.5);
  return `M${r(x - rad)},${r(y)} a${r(rad)},${r(rad)} 0 1,0 ${r(rad * 2)},0 a${r(rad)},${r(rad)} 0 1,0 ${r(-rad * 2)},0 Z`;
}

/** The SVG path the renderer fills for a stroke (dot or freehand outline). */
export function strokePath(stroke: StrokeGeometryInput, complete = true): string {
  if (stroke.points.length === 0) return '';
  if (isDot(stroke.points)) return dotPath(stroke);
  return outlineToSvgPath(strokeOutline(stroke, complete));
}

/**
 * Moves a stroke's origin to the top-left of its points, so x/y can later be used to
 * move it and points stay small numbers. Input points are in world coordinates.
 */
export function normaliseStroke<T extends { x: number; y: number; points: StrokePoint[] }>(stroke: T): T {
  if (stroke.points.length === 0) return stroke;
  let minX = Infinity;
  let minY = Infinity;
  for (const [x, y] of stroke.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  return {
    ...stroke,
    x: stroke.x + minX,
    y: stroke.y + minY,
    points: stroke.points.map(([x, y, p]) => [r(x - minX), r(y - minY), r(p)] as StrokePoint),
  };
}
