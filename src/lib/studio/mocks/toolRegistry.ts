// Mock of Person A's tool registry (S3). The toolbar, settings panel and shortcut map are
// all built from this list, so adding a tool here never needs an interface change.

import type { ToolDefinition, ToolId, ToolSettings } from '../model';

export const MOCK_TOOL_REGISTRY: ToolDefinition[] = [
  { id: 'select', name: 'Select', icon: 'MousePointer2', shortcut: 'V', settings: [] },
  { id: 'pan', name: 'Pan (hold Space)', icon: 'Hand', shortcut: 'Space', settings: [] },
  { id: 'pen', name: 'Pen', icon: 'PenLine', shortcut: 'P', settings: ['color', 'size', 'opacity', 'preset'] },
  { id: 'pencil', name: 'Pencil', icon: 'Pencil', shortcut: 'B', settings: ['color', 'size', 'opacity', 'preset'] },
  { id: 'highlighter', name: 'Highlighter', icon: 'Highlighter', shortcut: 'H', settings: ['color', 'size', 'opacity'] },
  { id: 'eraser', name: 'Eraser', icon: 'Eraser', shortcut: 'E', settings: ['size'] },
  { id: 'shape', name: 'Shapes', icon: 'Shapes', shortcut: 'R', settings: ['shape', 'color', 'size', 'fill', 'outline', 'opacity'] },
  { id: 'text', name: 'Text', icon: 'Type', shortcut: 'T', settings: ['color', 'size'] },
  { id: 'laser', name: 'Laser pointer', icon: 'Wand2', shortcut: 'L', settings: ['color'] },
  { id: 'equation', name: 'Equation', icon: 'Sigma', shortcut: 'Q', settings: ['color'] },
];

/** Starting settings per tool; the workspace remembers changes per tool. */
export const DEFAULT_TOOL_SETTINGS: Record<ToolId, ToolSettings> = (() => {
  const common: ToolSettings = {
    color: '#17171a', size: 4, opacity: 1, fill: null, outline: true, preset: 'balanced', shape: 'rect',
  };
  return {
    select: common,
    pan: common,
    pen: { ...common, size: 4 },
    pencil: { ...common, color: '#55555c', size: 2, opacity: 0.85, preset: 'precise' },
    highlighter: { ...common, color: '#ffd84d', size: 22, opacity: 0.4 },
    eraser: { ...common, size: 20 },
    shape: { ...common, color: '#2450d6', size: 3 },
    text: { ...common, size: 28 },
    laser: { ...common, color: '#e5484d' },
    equation: { ...common },
  };
})();
