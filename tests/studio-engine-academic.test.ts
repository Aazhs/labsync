import assert from 'node:assert/strict';
import test from 'node:test';
import { createDsNode, dsCells, dsPointerOrigin, dsSize, withValues } from '../src/lib/studio/dataStructures';
import { fixtureBoard } from '../src/lib/studio/fixtures';
import { createFlowNode, flowAnchors } from '../src/lib/studio/flowchart';
import {
  boundsToBounds, connectedEdges, edgeEndpoints, hitTest, objectBounds, restyleObject, transformObject,
} from '../src/lib/studio/geometry';
import { CODE_STARTERS, codeLayout, highlightCode, normaliseCode } from '../src/lib/studio/highlight';
import type { CanvasObject, CodeObject, DataStructureEdgeObject, FlowEdgeObject } from '../src/lib/studio/model';

// ─── Code blocks ─────────────────────────────────────────────────────────────

test('C++ highlighting colours keywords, types, numbers and comments, and keeps every character', () => {
  const code = 'int main() {\n    // say hi\n    return 0;\n}';
  const lines = highlightCode(code, 'cpp');
  assert.equal(lines.length, 4);
  assert.equal(lines.map((l) => l.map((r) => r.text).join('')).join('\n'), code, 'text survives exactly');
  const tokens = Object.fromEntries(lines.flat().filter((r) => r.token).map((r) => [r.text.trim(), r.token]));
  assert.equal(tokens.int, 'type');
  assert.equal(tokens.return, 'keyword');
  assert.equal(tokens['0'], 'number');
  assert.equal(tokens['// say hi'], 'comment');
});

test('every language highlights its starter code without losing text', () => {
  for (const lang of ['c', 'cpp', 'java', 'python', 'javascript'] as const) {
    const src = CODE_STARTERS[lang];
    const lines = highlightCode(src, lang);
    assert.equal(lines.map((l) => l.map((r) => r.text).join('')).join('\n'), normaliseCode(src), lang);
    assert.ok(lines.flat().some((r) => r.token === 'keyword' || r.token === 'type'), `${lang} has some colour`);
  }
});

test('indentation is preserved: tabs become four spaces', () => {
  const lines = highlightCode('if x:\n\tpass', 'python');
  assert.equal(lines[1].map((r) => r.text).join(''), '    pass');
});

test('code blocks size to their code and scale with the font', () => {
  const small = codeLayout('a\nbb\nccc', 16);
  const tall = codeLayout('a\nbb\nccc\nd\ne', 16);
  const big = codeLayout('a\nbb\nccc', 32);
  assert.ok(tall.height > small.height);
  assert.ok(Math.abs(big.width - small.width * 2) < 1e-6);
  const wide = codeLayout('x'.repeat(80), 16);
  assert.ok(wide.width > small.width);
});

test('resizing or restyling a code block scales the font and re-fits the box', () => {
  const doc = fixtureBoard();
  const code = doc.pages[0].objects.find((o) => o.type === 'code') as CodeObject;
  const grown = transformObject(code, boundsToBounds({ x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0, width: 200, height: 200 }));
  assert.equal(grown.fontSize, code.fontSize * 2);
  assert.deepEqual([grown.width, grown.height], [codeLayout(code.code, grown.fontSize).width, codeLayout(code.code, grown.fontSize).height]);
  const restyled = restyleObject(code, { codeTheme: 'dark', codeLanguage: 'java', fontSize: 20 });
  assert.deepEqual([restyled.theme, restyled.language, restyled.fontSize], ['dark', 'java', 20]);
  assert.equal(restyled.width, codeLayout(code.code, 20).width);
});

// ─── Data structures ─────────────────────────────────────────────────────────

test('data-structure pieces are placed centred on the click with sensible cells', () => {
  const arr = createDsNode('arrayCell', { x: 200, y: 100 }, 3);
  assert.equal(arr.x + arr.width / 2, 200);
  assert.equal(arr.values.length, 5);
  assert.equal(dsCells(arr).length, 5);
  const node = createDsNode('listNode', { x: 0, y: 0 }, 0);
  assert.deepEqual(dsCells(node).map((c) => c.role), ['data', 'pointer']);
  const dbl = createDsNode('doublyListNode', { x: 0, y: 0 }, 0);
  assert.deepEqual(dsCells(dbl).map((c) => c.role), ['pointer', 'data', 'pointer']);
  assert.equal(dsCells(createDsNode('stack', { x: 0, y: 0 }, 0)).length, 3);
});

test('editing values resizes arrays but keeps their scale', () => {
  const arr = createDsNode('arrayCell', { x: 0, y: 0 }, 0);
  const doubled = { ...arr, width: arr.width * 2, height: arr.height * 2 };
  const edited = withValues(doubled, ['1', ' 2 ', '3'], 'A');
  assert.deepEqual(edited.values, ['1', '2', '3']);
  assert.equal(edited.label, 'A');
  const natural = dsSize('arrayCell', 3);
  assert.equal(edited.width, natural.width * 2);
  assert.equal(edited.height, natural.height * 2);
  // A single-value node keeps one value even if commas are typed.
  assert.deepEqual(withValues(createDsNode('listNode', { x: 0, y: 0 }, 0), ['1', '2'], '').values, ['1 2']);
});

test('a list node pointer starts in its "next" box and ends at the next node outline', () => {
  const a = createDsNode('listNode', { x: 100, y: 100 }, 0);
  const b = createDsNode('listNode', { x: 400, y: 100 }, 1);
  const edge: DataStructureEdgeObject = {
    id: 'e', type: 'dsEdge', x: 0, y: 0, rotation: 0, z: 2, locked: false,
    from: { objectId: a.id }, to: { objectId: b.id }, label: '', directed: true,
  };
  const byId = new Map<string, CanvasObject>([[a.id, a], [b.id, b], [edge.id, edge]]);
  const g = edgeEndpoints(edge, byId)!;
  assert.deepEqual(g.from, dsPointerOrigin(a));
  assert.ok(g.fromPointer);
  assert.equal(g.to.x, b.x, 'arrow stops at the left edge of the next node');
  assert.ok(hitTest(edge, { x: (g.from.x + g.to.x) / 2, y: g.from.y }, 2, byId));
});

test('tree edges stop at the circle outline', () => {
  const parent = createDsNode('treeNode', { x: 0, y: 0 }, 0);
  const child = createDsNode('treeNode', { x: 0, y: 200 }, 1);
  const edge: DataStructureEdgeObject = {
    id: 'e', type: 'dsEdge', x: 0, y: 0, rotation: 0, z: 2, locked: false,
    from: { objectId: parent.id }, to: { objectId: child.id }, label: '', directed: false,
  };
  const g = edgeEndpoints(edge, new Map<string, CanvasObject>([[parent.id, parent], [child.id, child]]))!;
  assert.ok(Math.abs(g.from.y - parent.height / 2) < 1e-9);
  assert.ok(Math.abs(g.to.y - (200 - child.height / 2)) < 1e-9);
});

// ─── Flowcharts ──────────────────────────────────────────────────────────────

test('flowchart arrows use the facing connection points', () => {
  const start = createFlowNode('terminal', { x: 0, y: 0 }, 0);
  const below = createFlowNode('decision', { x: 0, y: 200 }, 1);
  const right = createFlowNode('process', { x: 400, y: 0 }, 2);
  const byId = new Map<string, CanvasObject>([[start.id, start], [below.id, below], [right.id, right]]);
  const edge = (to: string): FlowEdgeObject => ({
    id: `e-${to}`, type: 'flowEdge', x: 0, y: 0, rotation: 0, z: 3, locked: false, from: { objectId: start.id }, to: { objectId: to }, label: '',
  });
  const down = edgeEndpoints(edge(below.id), byId)!;
  assert.deepEqual(down.from, flowAnchors(start)[2], 'leaves from the bottom');
  assert.deepEqual(down.to, flowAnchors(below)[0], 'enters at the top');
  const across = edgeEndpoints(edge(right.id), byId)!;
  assert.deepEqual(across.from, flowAnchors(start)[1]);
  assert.deepEqual(across.to, flowAnchors(right)[3]);
});

test('connectors follow their pieces when the pieces move', () => {
  const a = createFlowNode('process', { x: 0, y: 0 }, 0);
  const b = createFlowNode('process', { x: 0, y: 300 }, 1);
  const edge: FlowEdgeObject = { id: 'e', type: 'flowEdge', x: 0, y: 0, rotation: 0, z: 2, locked: false, from: { objectId: a.id }, to: { objectId: b.id }, label: 'Yes' };
  const before = edgeEndpoints(edge, new Map<string, CanvasObject>([[a.id, a], [b.id, b]]))!;
  const movedB = { ...b, x: b.x + 50 };
  const after = edgeEndpoints(edge, new Map<string, CanvasObject>([[a.id, a], [b.id, movedB]]))!;
  assert.equal(after.to.x, before.to.x + 50);
  assert.ok(objectBounds(edge, new Map<string, CanvasObject>([[a.id, a], [b.id, b]])).height > 0);
});

test('deleting a piece finds the connectors attached to it', () => {
  const doc = fixtureBoard();
  const objects = doc.pages[0].objects;
  assert.deepEqual(connectedEdges(objects, new Set(['o-ds1'])).map((e) => e.id), ['o-dsedge']);
  assert.deepEqual(connectedEdges(objects, new Set(['o-flow2'])).map((e) => e.id), ['o-flowedge']);
  assert.deepEqual(connectedEdges(objects, new Set(['o-text'])), []);
});

test('a connector to a deleted piece resolves to nothing instead of crashing', () => {
  const doc = fixtureBoard();
  const edge = doc.pages[0].objects.find((o) => o.id === 'o-dsedge') as DataStructureEdgeObject;
  assert.equal(edgeEndpoints(edge, new Map()), null);
});

// ─── Saving (task A6.1) ──────────────────────────────────────────────────────

test('a board survives a save/load round trip through JSON unchanged', async () => {
  const { createStudioStore } = await import('../src/lib/studio/store');
  const store = createStudioStore();
  const original = fixtureBoard();
  store.loadBoard(original.board, original.pages);
  const pageId = original.pages[0].id;
  // Make a few edits of different kinds, then save and reload.
  const commands = [
    { kind: 'add' as const, pageId, objects: [createFlowNode('io', { x: 900, y: 400 }, 50), createDsNode('stack', { x: 900, y: 600 }, 51)] },
    { kind: 'remove' as const, pageId, objects: [original.pages[0].objects[1]] },
  ];
  const saved: string[] = [];
  store.onCommitted((c) => saved.push(JSON.stringify(c)));
  for (const c of commands) store.applyCommand(c);
  const docOf = (s: typeof store) => ({ board: original.board, pages: original.board.pageIds.map((id) => s.getPage(id)!) });
  const json = JSON.stringify(docOf(store));
  const reloaded = createStudioStore();
  const parsed = JSON.parse(json);
  reloaded.loadBoard(parsed.board, parsed.pages);
  assert.deepEqual(docOf(reloaded), docOf(store));
  // Every command the autosave hears is plain JSON too.
  assert.deepEqual(saved.map((s) => JSON.parse(s)), JSON.parse(JSON.stringify(commands)));
});
