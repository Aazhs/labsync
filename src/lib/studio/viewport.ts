import type { Point, Viewport } from './model';

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;
export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, scale: 1 };

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** Container-relative screen position to world position. */
export function screenToWorld(v: Viewport, p: Point): Point {
  return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}

/** World position to container-relative screen position. */
export function worldToScreen(v: Viewport, p: Point): Point {
  return { x: p.x * v.scale + v.x, y: p.y * v.scale + v.y };
}

/** Zoom to `scale` while keeping the world point under `anchor` (screen) fixed. */
export function zoomAt(v: Viewport, anchor: Point, scale: number): Viewport {
  const next = clampScale(scale);
  const world = screenToWorld(v, anchor);
  return { scale: next, x: anchor.x - world.x * next, y: anchor.y - world.y * next };
}

export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/** Wheel delta to a zoom multiplier. Normalises line/page delta modes to pixels. */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  // Clamp so one notch of a coarse mouse wheel never jumps more than ~25%.
  const clamped = Math.max(-150, Math.min(150, px));
  return Math.exp(-clamped * 0.0015);
}
