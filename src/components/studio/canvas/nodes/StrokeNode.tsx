'use client';

import type { StrokeObject } from '@/lib/studio/model';
import { strokePath } from '@/lib/studio/strokes';

/**
 * Stroke painting, shared by committed strokes and the live layer.
 *
 * Outlines are cached per stroke object. Strokes are immutable records (edits produce
 * new objects), so caching by identity is safe: each outline is generated once.
 */

// Keyed by the points array, which moves and rotations keep, so dragging or rotating a
// stroke reuses its outline; the style key catches restyles that change the outline.
const pathCache = new WeakMap<StrokeObject['points'], { key: string; path: Path2D }>();

export function strokePath2D(stroke: StrokeObject): Path2D {
  const key = `${stroke.tool}|${stroke.size}|${stroke.preset}|${stroke.pressure}`;
  let entry = pathCache.get(stroke.points);
  if (!entry || entry.key !== key) {
    entry = { key, path: new Path2D(strokePath(stroke, true)) };
    pathCache.set(stroke.points, entry);
  }
  return entry.path;
}

let grain: CanvasPattern | null | undefined;

/** A small tile of light speckles that gives pencil strokes a paper-grain texture. */
function pencilGrain(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grain !== undefined) return grain;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 48;
  const t = tile.getContext('2d');
  if (!t) return (grain = null);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    t.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.45})`;
    t.fillRect(Math.floor(rand() * 48), Math.floor(rand() * 48), 1, 1);
  }
  return (grain = ctx.createPattern(tile, 'repeat'));
}

/**
 * Fills a stroke onto a raw 2D context already in the stroke's local space. Opacity is
 * applied by the caller (Konva node opacity, or globalAlpha on the live layer).
 */
export function paintStroke(ctx: CanvasRenderingContext2D, stroke: StrokeObject, path: Path2D): void {
  ctx.fillStyle = stroke.color;
  ctx.fill(path);
  if (stroke.tool === 'pencil') {
    const pattern = pencilGrain(ctx);
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fill(path);
    }
  }
}
