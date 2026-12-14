import { SCHEMA_VERSION, type BoardDocument, type BoardFile, type Page } from './model';

/**
 * A sample board with one of every object type. Shared by both halves' tests and by
 * the engine sandbox. Keep it valid against model.ts.
 */
export function fixtureBoard(): BoardDocument {
  const boardId = 'fixture-board';
  const base = { rotation: 0, locked: false };

  const page1: Page = {
    id: 'fixture-page-1',
    boardId,
    title: 'Linked lists',
    position: 0,
    background: 'grid',
    revision: 0,
    objects: [
      {
        ...base, id: 'o-stroke', type: 'stroke', x: 80, y: 60, z: 0, tool: 'pen',
        points: [[0, 20, 0.5], [12, 6, 0.5], [30, 0, 0.5], [52, 8, 0.5], [70, 24, 0.5], [92, 30, 0.5]],
        pressure: 'simulated', color: '#17171a', size: 4, opacity: 1, preset: 'balanced',
      },
      {
        ...base, id: 'o-shape', type: 'shape', shape: 'rectangle', x: 80, y: 140, z: 1,
        width: 160, height: 90, stroke: '#2450d6', strokeWidth: 3, fill: null, opacity: 1,
      },
      { ...base, id: 'o-text', type: 'text', x: 280, y: 60, z: 2, text: 'Introduction to Linked Lists', fontSize: 28, color: '#17171a', width: null },
      {
        ...base, id: 'o-code', type: 'code', x: 280, y: 140, z: 3, language: 'cpp',
        code: 'struct Node {\n    int data;\n    Node* next;\n};', fontSize: 16, theme: 'light', width: 320, height: 120,
      },
      { ...base, id: 'o-ds1', type: 'dsNode', kind: 'listNode', x: 80, y: 300, z: 4, values: ['10'], label: 'head', width: 100, height: 48 },
      { ...base, id: 'o-ds2', type: 'dsNode', kind: 'listNode', x: 240, y: 300, z: 5, values: ['20'], label: '', width: 100, height: 48 },
      {
        ...base, id: 'o-dsedge', type: 'dsEdge', x: 0, y: 0, z: 6,
        from: { objectId: 'o-ds1' }, to: { objectId: 'o-ds2' }, label: 'next', directed: true,
      },
      { ...base, id: 'o-flow1', type: 'flowNode', kind: 'terminal', x: 640, y: 60, z: 7, label: 'Start', width: 120, height: 48 },
      { ...base, id: 'o-flow2', type: 'flowNode', kind: 'decision', x: 640, y: 160, z: 8, label: 'head == NULL?', width: 160, height: 90 },
      {
        ...base, id: 'o-flowedge', type: 'flowEdge', x: 0, y: 0, z: 9,
        from: { objectId: 'o-flow1' }, to: { objectId: 'o-flow2' }, label: '',
      },
      {
        ...base, id: 'o-eq', type: 'equation', x: 640, y: 320, z: 10, latex: 'x^2',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="24" viewBox="0 0 40 24"><text x="0" y="18" font-size="18">x²</text></svg>',
        width: 40, height: 24, color: '#17171a',
      },
    ],
  };

  const page2: Page = { id: 'fixture-page-2', boardId, title: 'Page 2', position: 1, background: 'grid', revision: 0, objects: [] };

  return {
    board: {
      id: boardId,
      ownerId: 'fixture-teacher',
      title: 'Introduction to Linked Lists',
      pageIds: [page1.id, page2.id],
      settings: { defaultBackground: 'plain' },
      revision: 0,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    },
    pages: [page1, page2],
  };
}

/** An empty one-page board, for the sandbox and new-board tests. */
export function emptyBoard(id = 'scratch-board'): BoardDocument {
  const pageId = `${id}-page-1`;
  return {
    board: {
      id,
      ownerId: 'local',
      title: 'Untitled board',
      pageIds: [pageId],
      settings: { defaultBackground: 'plain' },
      revision: 0,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
    pages: [{ id: pageId, boardId: id, title: 'Page 1', position: 0, background: 'plain', revision: 0, objects: [] }],
  };
}

/** The fixture board as an exported JSON file. */
export function fixtureBoardFile(): BoardFile {
  const { board, pages } = fixtureBoard();
  return { schemaVersion: SCHEMA_VERSION, app: 'labsync-faculty-studio', exportedAt: board.updatedAt, board, pages };
}
