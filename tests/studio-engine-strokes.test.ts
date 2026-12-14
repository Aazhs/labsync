import assert from 'node:assert/strict';
import test from 'node:test';
import { DrawingEngine, type PointerSample } from '../src/lib/studio/DrawingEngine';
import type { Command, StrokeObject, StrokePoint } from '../src/lib/studio/model';
import { applyCommandToPage, createStudioStore, nextZ } from '../src/lib/studio/store';
import { fixtureBoard } from '../src/lib/studio/fixtures';
import {
  PRESETS, isDot, normaliseStroke, outlineToSvgPath, strokeOutline, strokePath, type StrokeGeometryInput,
} from '../src/lib/studio/strokes';

function geometry(points: StrokePoint[], preset: StrokeGeometryInput['preset'] = 'balanced'): StrokeGeometryInput {
  return { points, pressure: 'simulated', size: 4, preset };
}

/** A wobbly horizontal line, like a shaky mouse. */
function wobble(n = 60): StrokePoint[] {
  return Array.from({ length: n }, (_, i) => [i * 4, Math.sin(i * 1.7) * 3, 0.5] as StrokePoint);
}

// ─── Geometry ────────────────────────────────────────────────────────────────

test('a single point, or a tiny jitter, is drawn as a dot', () => {
  assert.ok(isDot([[5, 5, 0.5]]));
  assert.ok(isDot([[5, 5, 0.5], [5.3, 5.2, 0.5], [5.1, 5.6, 0.5]]));
  assert.ok(!isDot([[5, 5, 0.5], [9, 5, 0.5]]));
  const path = strokePath(geometry([[5, 5, 0.5]]));
  assert.match(path, /^M3,5 a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0 Z$/);
});

test('a two-point stroke still produces a closed outline', () => {
  const path = strokePath(geometry([[0, 0, 0.5], [20, 0, 0.5]]));
  assert.match(path, /^M.*Z$/);
  assert.ok(path.length > 20);
});

test('a long stroke produces a closed outline that covers its points', () => {
  const pts = wobble(200);
  const outline = strokeOutline(geometry(pts));
  assert.ok(outline.length > 50);
  const xs = outline.map((p) => p[0]);
  assert.ok(Math.min(...xs) <= 0 && Math.max(...xs) >= pts[pts.length - 1][0] - 1);
  assert.match(outlineToSvgPath(outline), /^M.*Z$/);
});

test('each preset gives a different outline, and Smooth is calmer than Precise', () => {
  const pts = wobble();
  const outlines = (['precise', 'balanced', 'smooth'] as const).map((p) => strokeOutline(geometry(pts, p)));
  const paths = outlines.map((o) => outlineToSvgPath(o));
  assert.equal(new Set(paths).size, 3);
  // Smoothing reduces the vertical wobble of the outline.
  const spread = (o: number[][]) => Math.max(...o.map((p) => p[1])) - Math.min(...o.map((p) => p[1]));
  assert.ok(spread(outlines[2]) < spread(outlines[0]), 'smooth should wobble less than precise');
  assert.ok(PRESETS.smooth.streamline > PRESETS.balanced.streamline && PRESETS.balanced.streamline > PRESETS.precise.streamline);
});

test('normaliseStroke moves the origin to the top-left of the points', () => {
  const s = normaliseStroke({ x: 0, y: 0, points: [[110, 205, 0.5], [100, 200, 0.4], [130, 260, 0.6]] as StrokePoint[] });
  assert.equal(s.x, 100);
  assert.equal(s.y, 200);
  assert.deepEqual(s.points, [[10, 5, 0.5], [0, 0, 0.4], [30, 60, 0.6]]);
});

// ─── Engine ──────────────────────────────────────────────────────────────────

function harness() {
  const frames: Array<StrokeObject | null> = [];
  const committed: StrokeObject[] = [];
  const queued: Array<() => void> = [];
  const engine = new DrawingEngine({
    toWorld: (x, y) => ({ x: x / 2, y: y / 2 }), // a 200% zoom
    onFrame: (live) => frames.push(live && { ...live, points: [...live.points] }),
    onCommit: (s) => committed.push(s),
    requestFrame: (cb) => queued.push(cb),
    cancelFrame: () => {},
  });
  const flush = () => queued.splice(0).forEach((cb) => cb());
  return { engine, frames, committed, flush };
}

const settings = { tool: 'pen' as const, color: '#000', size: 4, opacity: 1, preset: 'balanced' as const };

function ev(x: number, y: number, extra: Partial<PointerSample> = {}): PointerSample {
  return { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, pressure: 0.5, ...extra };
}

test('engine batches redraws to one per frame and commits once on pointer-up', () => {
  const { engine, frames, committed, flush } = harness();
  engine.begin(ev(100, 100), settings);
  for (let i = 1; i <= 10; i++) engine.move(ev(100 + i * 10, 100));
  assert.equal(frames.length, 0, 'nothing drawn until the frame fires');
  flush();
  assert.equal(frames.length, 1);
  assert.equal(frames[0]!.points.length, 11);
  engine.end(ev(220, 100));
  assert.equal(committed.length, 1);
  assert.equal(frames.at(-1), null, 'live layer cleared at commit');
  const s = committed[0];
  assert.equal(s.pressure, 'simulated');
  assert.equal(s.x, 50); // world = client / 2, normalised to the top-left
  assert.equal(s.y, 50);
  assert.deepEqual(s.points[0], [0, 0, 0.5]);
  assert.equal(s.points.length, 12);
});

test('engine reads coalesced events when the browser provides them', () => {
  const { engine, committed } = harness();
  engine.begin(ev(0, 0), settings);
  engine.move(ev(40, 0, { getCoalescedEvents: () => [ev(10, 0), ev(20, 0), ev(30, 0), ev(40, 0)] }));
  engine.end();
  assert.deepEqual(committed[0].points.map((p) => p[0]), [0, 5, 10, 15, 20]);
});

test('engine uses real pressure for a stylus and drops duplicate samples', () => {
  const { engine, committed } = harness();
  engine.begin(ev(0, 0, { pointerType: 'pen', pressure: 0.2 }), settings);
  engine.move(ev(0, 0, { pointerType: 'pen', pressure: 0.9 })); // same spot, harder press
  engine.move(ev(20, 0, { pointerType: 'pen', pressure: 0.7 }));
  engine.end();
  const s = committed[0];
  assert.equal(s.pressure, 'real');
  assert.deepEqual(s.points, [[0, 0, 0.9], [10, 0, 0.7]]);
});

test('engine ignores other pointers and cancel() commits nothing', () => {
  const { engine, committed } = harness();
  engine.begin(ev(0, 0), settings);
  engine.move(ev(50, 50, { pointerId: 2 }));
  assert.equal(engine.getLiveStroke()!.points.length, 1);
  engine.cancel();
  assert.equal(engine.end(), null);
  assert.equal(committed.length, 0);
  assert.equal(engine.drawing, false);
});

test('a click with no movement commits a dot', () => {
  const { engine, committed } = harness();
  engine.begin(ev(30, 30), settings);
  engine.end(ev(30, 30));
  assert.equal(committed[0].points.length, 1);
  assert.ok(isDot(committed[0].points));
});

// ─── Store ───────────────────────────────────────────────────────────────────

test('store applies add / update / remove commands and notifies listeners', () => {
  const store = createStudioStore();
  const doc = fixtureBoard();
  store.loadBoard(doc.board, doc.pages);
  const page = doc.pages[0];
  const heard: Command[] = [];
  store.onCommitted((c) => heard.push(c));

  const stroke = { ...(page.objects[0] as StrokeObject), id: 'new-stroke', z: nextZ(page) };
  store.applyCommand({ kind: 'add', pageId: page.id, objects: [stroke] });
  let current = store.getPage(store.getActivePageId()!)!;
  assert.equal(current.objects.at(-1)!.id, 'new-stroke');

  const moved = { ...stroke, x: stroke.x + 10 };
  store.applyCommand({ kind: 'update', pageId: page.id, before: [stroke], after: [moved] });
  current = store.getPage(store.getActivePageId()!)!;
  assert.equal(current.objects.find((o) => o.id === 'new-stroke')!.x, stroke.x + 10);

  store.applyCommand({ kind: 'remove', pageId: page.id, objects: [moved] });
  current = store.getPage(store.getActivePageId()!)!;
  assert.equal(current.objects.length, page.objects.length);
  assert.equal(heard.length, 3);
  assert.equal(doc.pages[0], page, 'the original document is never mutated');
});

test('applyCommandToPage ignores commands for other pages', () => {
  const page = fixtureBoard().pages[1];
  assert.equal(applyCommandToPage(page, { kind: 'remove', pageId: 'other', objects: [] }), page);
});
