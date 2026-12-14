import { newId, type DataStructureKind, type DataStructureNodeObject, type Point } from './model';

/**
 * Data-structure pieces: their starting values, sizes and the layout of their cells.
 * Shared by the renderer, hit testing and connectors, so they always agree.
 */

export const DS_KINDS: Array<{ id: DataStructureKind; label: string }> = [
  { id: 'arrayCell', label: 'Array' },
  { id: 'listNode', label: 'Linked-list node' },
  { id: 'doublyListNode', label: 'Doubly linked node' },
  { id: 'stack', label: 'Stack' },
  { id: 'queue', label: 'Queue' },
  { id: 'treeNode', label: 'Tree node' },
  { id: 'bstNode', label: 'BST node' },
  { id: 'graphVertex', label: 'Graph vertex' },
];

const DEFAULT_VALUES: Record<DataStructureKind, string[]> = {
  arrayCell: ['7', '2', '9', '4', '5'],
  listNode: ['10'],
  doublyListNode: ['10'],
  stack: ['30', '20', '10'],
  queue: ['4', '8', '15', '16'],
  treeNode: ['8'],
  bstNode: ['50'],
  graphVertex: ['A'],
};

const DEFAULT_LABEL: Partial<Record<DataStructureKind, string>> = { stack: 'top', queue: '' };

/** Base cell size at scale 1. */
const CELL = { w: 56, h: 48 };
const CIRCLE = 56;
/** Space under arrays and queues for index / front-rear labels. */
export const DS_CAPTION = 18;

export function isCircular(kind: DataStructureKind): boolean {
  return kind === 'treeNode' || kind === 'bstNode' || kind === 'graphVertex';
}

/** Natural size for a node at a given scale (1 = default). */
export function dsSize(kind: DataStructureKind, count: number, scale = 1): { width: number; height: number } {
  const n = Math.max(1, count);
  switch (kind) {
    case 'arrayCell':
    case 'queue':
      return { width: CELL.w * n * scale, height: (CELL.h + DS_CAPTION) * scale };
    case 'stack':
      return { width: 96 * scale, height: 40 * n * scale };
    case 'listNode':
      return { width: 120 * scale, height: CELL.h * scale };
    case 'doublyListNode':
      return { width: 156 * scale, height: CELL.h * scale };
    default:
      return { width: CIRCLE * scale, height: CIRCLE * scale };
  }
}

/** The node's current scale relative to its natural size (kept when values change). */
export function dsScale(node: DataStructureNodeObject): number {
  const natural = dsSize(node.kind, node.values.length);
  return node.height / natural.height;
}

export function createDsNode(kind: DataStructureKind, at: Point, z: number): DataStructureNodeObject {
  const values = [...DEFAULT_VALUES[kind]];
  const { width, height } = dsSize(kind, values.length);
  return {
    id: newId(), type: 'dsNode', kind, values, label: DEFAULT_LABEL[kind] ?? '',
    x: at.x - width / 2, y: at.y - height / 2, width, height, rotation: 0, z, locked: false,
  };
}

/** Replaces a node's values, resizing it to fit while keeping its scale. */
export function withValues(node: DataStructureNodeObject, values: string[], label: string): DataStructureNodeObject {
  const clean = values.map((v) => v.trim()).filter((v, i) => v !== '' || i === 0);
  const vals = clean.length ? clean : [''];
  const single = !['arrayCell', 'stack', 'queue'].includes(node.kind);
  const finalValues = single ? [vals.join(' ')] : vals;
  const { width, height } = dsSize(node.kind, finalValues.length, dsScale(node));
  return { ...node, values: finalValues, label, width, height };
}

export interface DsCell {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  /** 'pointer' cells hold a next/prev pointer rather than data. */
  role: 'data' | 'pointer';
}

/** Cells of a node, relative to its x/y. Circular nodes have one cell, its bounding box. */
export function dsCells(node: DataStructureNodeObject): DsCell[] {
  const { width: w, height: h, values } = node;
  switch (node.kind) {
    case 'arrayCell':
    case 'queue': {
      const body = h * (CELL.h / (CELL.h + DS_CAPTION));
      const cw = w / Math.max(1, values.length);
      return values.map((text, i) => ({ x: i * cw, y: 0, width: cw, height: body, text, role: 'data' as const }));
    }
    case 'stack': {
      const ch = h / Math.max(1, values.length);
      return values.map((text, i) => ({ x: 0, y: i * ch, width: w, height: ch, text, role: 'data' as const }));
    }
    case 'listNode': {
      const data = w * 0.6;
      return [
        { x: 0, y: 0, width: data, height: h, text: values[0] ?? '', role: 'data' },
        { x: data, y: 0, width: w - data, height: h, text: '', role: 'pointer' },
      ];
    }
    case 'doublyListNode': {
      const side = w * 0.25;
      return [
        { x: 0, y: 0, width: side, height: h, text: '', role: 'pointer' },
        { x: side, y: 0, width: w - side * 2, height: h, text: values[0] ?? '', role: 'data' },
        { x: w - side, y: 0, width: side, height: h, text: '', role: 'pointer' },
      ];
    }
    default:
      return [{ x: 0, y: 0, width: w, height: h, text: values[0] ?? '', role: 'data' }];
  }
}

/** Where an outgoing pointer starts: the centre of the last pointer cell (the "next" box). */
export function dsPointerOrigin(node: DataStructureNodeObject): Point | null {
  const cells = dsCells(node).filter((c) => c.role === 'pointer');
  const c = cells[cells.length - 1];
  return c ? { x: node.x + c.x + c.width / 2, y: node.y + c.y + c.height / 2 } : null;
}

/** Captions drawn under arrays (indices) and queues (front / rear). */
export function dsCaptions(node: DataStructureNodeObject): Array<{ x: number; text: string }> {
  if (node.kind !== 'arrayCell' && node.kind !== 'queue') return [];
  const cw = node.width / Math.max(1, node.values.length);
  if (node.kind === 'arrayCell') return node.values.map((_, i) => ({ x: i * cw + cw / 2, text: String(i) }));
  if (node.values.length === 1) return [{ x: cw / 2, text: 'front · rear' }];
  return [
    { x: cw / 2, text: 'front' },
    { x: node.width - cw / 2, text: 'rear' },
  ];
}
