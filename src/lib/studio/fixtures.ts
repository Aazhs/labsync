// Sample board with one of every object type. Both halves use it in tests.

import { SCHEMA_VERSION, type Board, type BoardFile, type CanvasObject, type Page } from './model';

const base = { rotation: 0, locked: false };

// A tiny hand-written MathJax-style SVG so the fixture renders without MathJax.
const EQUATION_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">' +
  '<text x="4" y="28" font-family="serif" font-size="24" font-style="italic" fill="currentColor">E = mc²</text></svg>';

export const FIXTURE_OBJECTS: CanvasObject[] = [
  {
    ...base, id: 'obj-stroke', type: 'stroke', x: 100, y: 120, z: 1,
    points: [[0, 0, 0.5], [20, 8, 0.6], [45, 12, 0.7], [80, 10, 0.6], [120, 0, 0.5]],
    tool: 'pen', color: '#17171a', size: 6, opacity: 1, preset: 'balanced',
  },
  {
    ...base, id: 'obj-shape', type: 'shape', x: 300, y: 100, z: 2, shape: 'rect',
    width: 200, height: 120, stroke: '#2450d6', fill: 'rgba(36, 80, 214, 0.12)', strokeWidth: 3, opacity: 1,
  },
  {
    ...base, id: 'obj-text', type: 'text', x: 100, y: 40, z: 3,
    text: 'Introduction to Linked Lists', width: 700, fontSize: 40, color: '#17171a', bold: true,
  },
  {
    ...base, id: 'obj-code', type: 'code', x: 600, y: 100, z: 4, language: 'cpp', fontSize: 18,
    code: 'struct Node {\n  int value;\n  Node* next;\n};', width: 380, height: 150,
  },
  {
    ...base, id: 'obj-flow-a', type: 'flowNode', x: 100, y: 350, z: 5, shape: 'terminal',
    label: 'Start', width: 160, height: 60, fill: '#ffffff', stroke: '#1b2a4a',
  },
  {
    ...base, id: 'obj-flow-b', type: 'flowNode', x: 100, y: 480, z: 6, shape: 'decision',
    label: 'head == NULL?', width: 200, height: 110, fill: '#ffffff', stroke: '#1b2a4a',
  },
  {
    ...base, id: 'obj-flow-edge', type: 'flowEdge', x: 0, y: 0, z: 7,
    from: 'obj-flow-a', to: 'obj-flow-b', label: '', color: '#1b2a4a',
  },
  {
    ...base, id: 'obj-equation', type: 'equation', x: 1100, y: 120, z: 8,
    latex: 'E = mc^2', svg: EQUATION_SVG, width: 120, height: 40, color: '#17171a',
  },
  {
    ...base, id: 'obj-ds-a', type: 'dsNode', x: 600, y: 400, z: 9, kind: 'listNode',
    values: ['3'], width: 120, height: 60, color: '#2450d6',
  },
  {
    ...base, id: 'obj-ds-b', type: 'dsNode', x: 800, y: 400, z: 10, kind: 'listNode',
    values: ['7'], width: 120, height: 60, color: '#2450d6',
  },
  {
    ...base, id: 'obj-ds-edge', type: 'dsEdge', x: 0, y: 0, z: 11, from: 'obj-ds-a', to: 'obj-ds-b', color: '#2450d6',
  },
];

export const FIXTURE_BOARD_ID = 'board-fixture';

export function fixtureBoard(): { board: Board; pages: Page[] } {
  const pages: Page[] = [
    {
      id: 'page-fixture-1', boardId: FIXTURE_BOARD_ID, title: 'Every object', position: 0,
      background: 'grid', objects: structuredClone(FIXTURE_OBJECTS), revision: 1,
    },
    {
      id: 'page-fixture-2', boardId: FIXTURE_BOARD_ID, title: 'Notes', position: 1,
      background: 'ruled', objects: [], revision: 1,
    },
  ];
  const board: Board = {
    id: FIXTURE_BOARD_ID,
    ownerId: 'teacher-fixture',
    title: 'Fixture board',
    pageIds: pages.map((p) => p.id),
    settings: { defaultBackground: 'plain' },
    revision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  return { board, pages };
}

export function fixtureBoardFile(): BoardFile {
  const { board, pages } = fixtureBoard();
  return { schemaVersion: SCHEMA_VERSION, app: 'labsync-faculty-studio', exportedAt: board.updatedAt, board, pages };
}
