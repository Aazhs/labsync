import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureBoard, emptyBoard } from '../src/lib/studio/fixtures';
import {
  boundsToBounds, canRotate, cloneObjects, containsBounds, eraseStroke, hitTest, objectBounds, restyleObject, rotateObject,
  rotatePoint, snapAngle, topmostAt, transformObject, translation,
} from '../src/lib/studio/geometry';
import { HistoryManager, invertCommand } from '../src/lib/studio/HistoryManager';
import type { CanvasObject, Command, ShapeObject, StrokeObject, StrokePoint, TextObject } from '../src/lib/studio/model';
import { applyCommandToPage, createStudioStore } from '../src/lib/studio/store';

function stroke(points: Array<[number, number]>, extra: Partial<StrokeObject> = {}): StrokeObject {
  return {
    id: 's', type: 'stroke', x: 0, y: 0, rotation: 0, z: 0, locked: false, tool: 'pen',
    points: points.map(([x, y]) => [x, y, 0.5] as StrokePoint), pressure: 'simulated',
    color: '#000', size: 4, opacity: 1, preset: 'balanced', ...extra,
  };
}

function shape(extra: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id: 'r', type: 'shape', shape: 'rectangle', x: 100, y: 100, width: 100, height: 50, rotation: 0, z: 1,
    locked: false, stroke: '#000', strokeWidth: 2, fill: null, opacity: 1, ...extra,
  };
}

// ─── History ─────────────────────────────────────────────────────────────────

test('inverting a command twice gives it back, and batches invert in reverse order', () => {
  const a = stroke([[0, 0], [10, 0]]);
  const b = { ...a, id: 't' };
  const batch: Command = {
    kind: 'batch', pageId: 'p', commands: [
      { kind: 'remove', pageId: 'p', objects: [a] },
      { kind: 'add', pageId: 'p', objects: [b] },
    ],
  };
  assert.deepEqual(invertCommand(invertCommand(batch)), batch);
  const inv = invertCommand(batch);
  assert.equal(inv.kind, 'batch');
  if (inv.kind === 'batch') assert.deepEqual(inv.commands.map((c) => c.kind), ['remove', 'add']);
});

test('undo then redo returns exactly the same page for add, update, remove and batch', () => {
  const store = createStudioStore();
  (() => { const d = fixtureBoard(); store.loadBoard(d.board, d.pages); })();
  const snapshots = () => store.getPage(store.getActivePageId()!)!;
  const start = snapshots();
  const pageId = start.id;
  const s = start.objects[0] as StrokeObject;
  const cmds: Command[] = [
    { kind: 'add', pageId, objects: [{ ...s, id: 'n1', z: 99 }] },
    { kind: 'update', pageId, before: [s], after: [{ ...s, color: '#f00' }] },
    { kind: 'remove', pageId, objects: [start.objects[1]] },
    { kind: 'batch', pageId, commands: [{ kind: 'remove', pageId, objects: [start.objects[2]] }, { kind: 'add', pageId, objects: [{ ...s, id: 'n2', z: 100 }] }] },
  ];
  const after: unknown[] = [];
  for (const c of cmds) {
    store.applyCommand(c);
    after.push(snapshots());
  }
  for (let i = cmds.length - 1; i >= 0; i--) {
    store.undo();
    assert.deepEqual(snapshots().objects, i === 0 ? start.objects : (after[i - 1] as typeof start).objects);
  }
  assert.equal(store.canUndo(), false);
  for (let i = 0; i < cmds.length; i++) {
    store.redo();
    assert.deepEqual(snapshots().objects, (after[i] as typeof start).objects);
  }
  assert.equal(store.canRedo(), false);
});

test('a new action clears redo, history is per page, and undo is capped', () => {
  const h = new HistoryManager(3);
  const add = (pageId: string, id: string): Command => ({ kind: 'add', pageId, objects: [{ ...stroke([[0, 0]]), id }] });
  h.record(add('a', '1'));
  h.record(add('b', '2'));
  assert.ok(h.undo('a'));
  assert.ok(h.canRedo('a'));
  assert.ok(h.canUndo('b'), 'page b keeps its own history');
  h.record(add('a', '3'));
  assert.equal(h.canRedo('a'), false);
  for (const id of ['4', '5', '6', '7']) h.record(add('a', id));
  let n = 0;
  while (h.undo('a')) n++;
  assert.equal(n, 3);
});

test('undo notifies autosave listeners too', () => {
  const store = createStudioStore();
  (() => { const d = emptyBoard(); store.loadBoard(d.board, d.pages); })();
  const pageId = store.getActivePageId()!;
  const heard: string[] = [];
  store.onCommitted((c) => heard.push(c.kind));
  store.applyCommand({ kind: 'add', pageId, objects: [stroke([[0, 0], [5, 5]])] });
  store.undo();
  store.redo();
  assert.deepEqual(heard, ['add', 'remove', 'add']);
});

// ─── Partial erasing ─────────────────────────────────────────────────────────

test('erasing through the middle of a stroke leaves two pieces', () => {
  const s = stroke([[0, 0], [100, 0], [200, 0]], { x: 50, y: 50 });
  const pieces = eraseStroke(s, { x: 150, y: 50 }, 10)!;
  assert.equal(pieces.length, 2);
  const [left, right] = pieces.map((p) => objectBounds(p));
  assert.ok(left.x + left.width < 150 - 10, 'left piece stops before the eraser');
  assert.ok(right.x > 150 + 10 - 4, 'right piece starts after the eraser');
  assert.ok(pieces.every((p) => p.id !== s.id && p.color === s.color && p.z === s.z));
});

test('the eraser catches a fast straight line even between its two points', () => {
  const s = stroke([[0, 0], [400, 0]]);
  const pieces = eraseStroke(s, { x: 200, y: 0 }, 6)!;
  assert.equal(pieces.length, 2);
});

test('a miss returns null and erasing the whole stroke returns no pieces', () => {
  const s = stroke([[0, 0], [20, 0]]);
  assert.equal(eraseStroke(s, { x: 500, y: 500 }, 10), null);
  assert.deepEqual(eraseStroke(s, { x: 10, y: 0 }, 50), []);
});

test('erasing one stroke never touches a stroke crossing it', () => {
  const horizontal = stroke([[0, 50], [100, 50]], { id: 'h' });
  const vertical = stroke([[50, 0], [50, 100]], { id: 'v' });
  // The eraser sits on the vertical stroke, away from the crossing point.
  assert.ok(eraseStroke(vertical, { x: 50, y: 10 }, 5));
  assert.equal(eraseStroke(horizontal, { x: 50, y: 10 }, 5), null);
});

// ─── Hit testing and selection ───────────────────────────────────────────────

test('hit testing: strokes by distance, unfilled shapes by outline, filled shapes inside', () => {
  const s = stroke([[0, 0], [100, 0]]);
  assert.ok(hitTest(s, { x: 50, y: 3 }, 2));
  assert.ok(!hitTest(s, { x: 50, y: 20 }, 2));

  const open = shape();
  assert.ok(hitTest(open, { x: 100, y: 125 }, 3), 'on the left edge');
  assert.ok(!hitTest(open, { x: 150, y: 125 }, 3), 'empty middle of an unfilled rectangle');
  assert.ok(hitTest(shape({ fill: '#eee' }), { x: 150, y: 125 }, 3), 'filled middle');

  const ellipse = shape({ shape: 'ellipse' });
  assert.ok(hitTest(ellipse, { x: 200, y: 125 }, 3));
  assert.ok(!hitTest(ellipse, { x: 150, y: 125 }, 3));

  const line = shape({ shape: 'arrow', width: 100, height: 100, x: 0, y: 0 });
  assert.ok(hitTest(line, { x: 50, y: 51 }, 3));
  assert.ok(!hitTest(line, { x: 90, y: 10 }, 3));
});

test('topmostAt picks the highest object and skips locked ones', () => {
  const low = shape({ id: 'low', fill: '#eee', z: 0 });
  const high = shape({ id: 'high', fill: '#eee', z: 1 });
  assert.equal(topmostAt([low, high], { x: 150, y: 125 }, 1)!.id, 'high');
  assert.equal(topmostAt([low, { ...high, locked: true }], { x: 150, y: 125 }, 1)!.id, 'low');
});

test('box selection needs the object fully inside', () => {
  const b = objectBounds(shape());
  assert.ok(containsBounds({ x: 90, y: 90, width: 120, height: 70 }, b));
  assert.ok(!containsBounds({ x: 120, y: 90, width: 120, height: 70 }, b));
});

// ─── Move, resize, restyle, clone ────────────────────────────────────────────

test('moving and resizing objects', () => {
  const s = stroke([[0, 0], [10, 20]], { x: 5, y: 5 });
  const moved = transformObject(s, translation(10, -5));
  assert.deepEqual([moved.x, moved.y, moved.points], [15, 0, s.points]);

  const from = { x: 0, y: 0, width: 100, height: 100 };
  const a = boundsToBounds(from, { x: 0, y: 0, width: 200, height: 50 });
  const scaled = transformObject(s, a);
  assert.deepEqual(scaled.points.map((p) => [p[0], p[1]]), [[0, 0], [20, 10]]);
  assert.equal(scaled.size, s.size, 'stroke width is kept');

  const r = transformObject(shape(), a);
  assert.deepEqual([r.x, r.y, r.width, r.height], [200, 50, 200, 25]);

  const t: TextObject = { id: 't', type: 'text', x: 0, y: 0, rotation: 0, z: 0, locked: false, text: 'hi', fontSize: 20, color: '#000', width: null };
  assert.equal(transformObject(t, boundsToBounds(from, { x: 0, y: 0, width: 200, height: 200 })).fontSize, 40);
});

test('restyling maps colour/width/fill onto each object type', () => {
  const r = restyleObject(shape(), { color: '#f00', fill: '#eee', size: 6, opacity: 0.5 });
  assert.deepEqual([r.stroke, r.fill, r.strokeWidth, r.opacity], ['#f00', '#eee', 6, 0.5]);
  const s = restyleObject(stroke([[0, 0]]), { color: '#0f0', fill: '#eee' });
  assert.equal(s.color, '#0f0');
  assert.ok(!('fill' in s));
});

test('cloning gives new ids, new z order, and re-points connectors at the copies', () => {
  const doc = fixtureBoard();
  const objs = doc.pages[0].objects.filter((o) => ['o-ds1', 'o-ds2', 'o-dsedge'].includes(o.id));
  const copies = cloneObjects(objs, translation(20, 0), 50);
  assert.equal(copies.length, 3);
  assert.ok(copies.every((c) => !objs.some((o) => o.id === c.id)));
  assert.deepEqual(copies.map((c) => c.z), [50, 51, 52]);
  const edge = copies.find((c) => c.type === 'dsEdge') as Extract<CanvasObject, { type: 'dsEdge' }>;
  const ids = new Set(copies.map((c) => c.id));
  assert.ok('objectId' in edge.from && ids.has(edge.from.objectId));
  assert.ok('objectId' in edge.to && ids.has(edge.to.objectId));
});

test('shift-drawing a line snaps to 15 degree steps', () => {
  const p = snapAngle(100, 8);
  assert.ok(Math.abs(p.y) < 1e-9 && Math.abs(p.x - Math.hypot(100, 8)) < 1e-9);
  const d = snapAngle(100, 95);
  assert.ok(Math.abs(d.x - d.y) < 1e-9, '45 degrees');
});

test('applying a batch command erases and adds in one step', () => {
  const page = emptyBoard().pages[0];
  const s = stroke([[0, 0], [100, 0]], { id: 'orig' });
  const withStroke = applyCommandToPage(page, { kind: 'add', pageId: page.id, objects: [s] });
  const pieces = eraseStroke(s, { x: 50, y: 0 }, 5)!;
  const after = applyCommandToPage(withStroke, {
    kind: 'batch', pageId: page.id, commands: [
      { kind: 'remove', pageId: page.id, objects: [s] },
      { kind: 'add', pageId: page.id, objects: pieces },
    ],
  });
  assert.equal(after.objects.length, 2);
  assert.ok(!after.objects.some((o) => o.id === 'orig'));
});

// ─── Rotation ────────────────────────────────────────────────────────────────

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('rotating around a centre moves the origin and adds to the rotation', () => {
  const p = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
  near(p.x, 0);
  near(p.y, 10);
  const r = rotateObject(shape(), { x: 150, y: 125 }, 90);
  near(r.x, 175);
  near(r.y, 75);
  assert.equal(r.rotation, 90);
  assert.equal(rotateObject(r, { x: 150, y: 125 }, 270).rotation, 0, 'a full turn comes back to 0');
});

test('a rotated object is hit and bounded where it is drawn', () => {
  // 100x50 rectangle, quarter-turned around its centre (150,125): it now stands 50 wide, 100 tall.
  const r = rotateObject(shape({ fill: '#ff000033' }), { x: 150, y: 125 }, 90);
  const b = objectBounds(r);
  near(b.x, 125 - 1, 1e-6);
  near(b.width, 50 + 2, 1e-6);
  near(b.height, 100 + 2, 1e-6);
  assert.ok(hitTest(r, { x: 150, y: 80 }, 0), 'inside the rotated shape');
  assert.equal(hitTest(r, { x: 105, y: 125 }, 0), false, 'where the unrotated shape was, but not any more');
});

test('erasing a rotated stroke keeps the leftover ink where it was', () => {
  const s = rotateObject(stroke([[0, 0], [100, 0]]), { x: 0, y: 0 }, 90); // now runs down from (0,0) to (0,100)
  const pieces = eraseStroke(s, { x: 0, y: 50 }, 8);
  assert.ok(pieces && pieces.length === 2);
  for (const piece of pieces!) {
    assert.equal(piece.rotation, 0, 'rotation is baked into the points');
    const b = objectBounds(piece);
    assert.ok(b.x > -5 && b.x + b.width < 5, 'still on the vertical line');
  }
});

test('diagram pieces and connectors are not rotatable', () => {
  const page = fixtureBoard().pages[0];
  const types = page.objects.filter(canRotate).map((o) => o.type);
  assert.deepEqual([...new Set(types)].sort(), ['code', 'equation', 'shape', 'stroke', 'text']);
  const node = page.objects.find((o) => o.type === 'flowNode')!;
  assert.equal(rotateObject(node, { x: 0, y: 0 }, 45), node);
});
