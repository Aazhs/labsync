import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_SCALE, MIN_SCALE, clampScale, panBy, screenToWorld, wheelZoomFactor, worldToScreen, zoomAt,
} from '../src/lib/studio/viewport';

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('screenToWorld and worldToScreen are inverses at any zoom', () => {
  for (const v of [
    { x: 0, y: 0, scale: 1 },
    { x: 120, y: -40, scale: 0.25 },
    { x: -333.5, y: 87.25, scale: 4 },
  ]) {
    for (const p of [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: -500, y: 1234.5 }]) {
      const back = screenToWorld(v, worldToScreen(v, p));
      close(back.x, p.x);
      close(back.y, p.y);
    }
  }
});

test('zoomAt keeps the world point under the anchor fixed', () => {
  const v = { x: 50, y: 30, scale: 1 };
  const anchor = { x: 400, y: 260 };
  const before = screenToWorld(v, anchor);
  for (const scale of [0.25, 1, 4]) {
    const z = zoomAt(v, anchor, scale);
    const after = screenToWorld(z, anchor);
    close(after.x, before.x);
    close(after.y, before.y);
    assert.equal(z.scale, scale);
  }
});

test('zoom is clamped to 10%..800%', () => {
  assert.equal(clampScale(0.001), MIN_SCALE);
  assert.equal(clampScale(100), MAX_SCALE);
  assert.equal(zoomAt({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0 }, 50).scale, MAX_SCALE);
});

test('panBy moves the viewport in screen pixels', () => {
  assert.deepEqual(panBy({ x: 1, y: 2, scale: 3 }, 10, -5), { x: 11, y: -3, scale: 3 });
});

test('wheelZoomFactor zooms in for negative delta, out for positive, and caps big notches', () => {
  assert.ok(wheelZoomFactor(-100, 0) > 1);
  assert.ok(wheelZoomFactor(100, 0) < 1);
  // Line-mode deltas (Firefox mice) are normalised, and one notch is capped.
  assert.equal(wheelZoomFactor(3, 1), wheelZoomFactor(48, 0));
  assert.equal(wheelZoomFactor(10_000, 0), wheelZoomFactor(150, 0));
});
