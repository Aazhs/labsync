import { newId, type FlowNodeKind, type FlowNodeObject, type Point } from './model';

/** Flowchart steps: default labels, sizes, outlines and connection points. */

export const FLOW_KINDS: Array<{ id: FlowNodeKind; label: string }> = [
  { id: 'terminal', label: 'Start / end' },
  { id: 'process', label: 'Process' },
  { id: 'decision', label: 'Decision' },
  { id: 'io', label: 'Input / output' },
];

const DEFAULTS: Record<FlowNodeKind, { label: string; width: number; height: number }> = {
  terminal: { label: 'Start', width: 140, height: 52 },
  process: { label: 'Process', width: 160, height: 64 },
  decision: { label: 'Condition?', width: 172, height: 100 },
  io: { label: 'Read input', width: 172, height: 64 },
};

export function createFlowNode(kind: FlowNodeKind, at: Point, z: number): FlowNodeObject {
  const d = DEFAULTS[kind];
  return {
    id: newId(), type: 'flowNode', kind, label: d.label, width: d.width, height: d.height,
    x: at.x - d.width / 2, y: at.y - d.height / 2, rotation: 0, z, locked: false,
  };
}

/** Label font size: grows and shrinks with the step's size. */
export function flowFontSize(node: FlowNodeObject): number {
  const d = DEFAULTS[node.kind];
  return Math.max(9, 16 * Math.sqrt((node.width * node.height) / (d.width * d.height)));
}

/** Slant of an input/output parallelogram. */
export function ioSlant(node: FlowNodeObject): number {
  return Math.min(node.width * 0.18, node.height * 0.5);
}

/** Outline points (relative to x/y) for diamond and parallelogram steps. */
export function flowPolygon(node: FlowNodeObject): number[] | null {
  const { width: w, height: h } = node;
  if (node.kind === 'decision') return [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2];
  if (node.kind === 'io') {
    const s = ioSlant(node);
    return [s, 0, w, 0, w - s, h, 0, h];
  }
  return null;
}

/** The four connection points (top, right, bottom, left) in world coordinates. */
export function flowAnchors(node: FlowNodeObject): Point[] {
  const { x, y, width: w, height: h } = node;
  const inset = node.kind === 'io' ? ioSlant(node) / 2 : 0;
  return [
    { x: x + w / 2, y },
    { x: x + w - inset, y: y + h / 2 },
    { x: x + w / 2, y: y + h },
    { x: x + inset, y: y + h / 2 },
  ];
}
