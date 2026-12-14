import type { ToolDefinition, ToolId, ToolSettings } from './model';

/**
 * Tool registry. The toolbar, settings panel and shortcut map are built from this list,
 * so adding or finishing a tool never needs a UI change. `ready` flips to true as the
 * engine implements each tool.
 */
export const TOOLS: ToolDefinition[] = [
  { id: 'select', label: 'Select', icon: 'MousePointer2', shortcut: 'V', settings: [], ready: true },
  { id: 'pan', label: 'Pan', icon: 'Hand', shortcut: 'Space', settings: [], ready: true },
  { id: 'pen', label: 'Pen', icon: 'PenLine', shortcut: 'P', settings: ['color', 'size', 'opacity', 'smoothing'], ready: true },
  { id: 'pencil', label: 'Pencil', icon: 'Pencil', shortcut: 'B', settings: ['color', 'size', 'smoothing'], ready: true },
  { id: 'highlighter', label: 'Highlighter', icon: 'Highlighter', shortcut: 'H', settings: ['color', 'size', 'opacity'], ready: true },
  { id: 'eraser', label: 'Eraser', icon: 'Eraser', shortcut: 'E', settings: ['eraserMode', 'size'], ready: true },
  { id: 'shape', label: 'Shapes', icon: 'Shapes', shortcut: 'R', settings: ['shapeKind', 'color', 'size', 'fill', 'outline', 'opacity'], ready: true },
  { id: 'arrow', label: 'Arrow', icon: 'MoveUpRight', shortcut: 'A', settings: ['color', 'size', 'opacity'], ready: true },
  { id: 'text', label: 'Text', icon: 'Type', shortcut: 'T', settings: ['color', 'fontSize'], ready: true },
  { id: 'code', label: 'Code block', icon: 'Code', shortcut: 'C', settings: ['codeLanguage', 'codeTheme', 'fontSize'], ready: true },
  { id: 'dataStructure', label: 'Data structures', icon: 'Network', shortcut: 'D', settings: ['dsKind'], ready: true },
  { id: 'flowchart', label: 'Flowchart', icon: 'Workflow', shortcut: 'F', settings: ['flowKind'], ready: true },
  { id: 'equation', label: 'Equation', icon: 'Sigma', shortcut: 'Q', settings: ['color'], ready: true },
  { id: 'laser', label: 'Laser pointer', icon: 'Wand2', shortcut: 'L', settings: ['color'], ready: true },
];

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t])) as Record<ToolId, ToolDefinition>;

export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  color: '#17171a',
  size: 4,
  opacity: 1,
  fill: null,
  outline: true,
  smoothing: 'balanced',
  fontSize: 24,
  eraserMode: 'partial',
  shapeKind: 'rectangle',
  codeLanguage: 'cpp',
  codeTheme: 'light',
  dsKind: 'listNode',
  flowKind: 'process',
};

/**
 * Starting settings for each tool. The workspace remembers settings per tool (task B4.1),
 * so the highlighter keeps its own colour and the eraser its own size.
 */
export const TOOL_DEFAULTS: Partial<Record<ToolId, Partial<ToolSettings>>> = {
  pen: { color: '#17171a', size: 4, opacity: 1 },
  pencil: { color: '#3b3b40', size: 3, opacity: 0.9 },
  highlighter: { color: '#ffd84d', size: 22, opacity: 0.55 },
  eraser: { size: 24, eraserMode: 'partial' },
  shape: { color: '#17171a', size: 3, opacity: 1, fill: null, shapeKind: 'rectangle' },
  arrow: { color: '#17171a', size: 3, opacity: 1 },
  text: { color: '#17171a', fontSize: 24 },
  laser: { color: '#ff2e2e' },
  equation: { color: '#17171a' },
  code: { fontSize: 16, codeLanguage: 'cpp', codeTheme: 'light' },
};

export function defaultSettingsFor(tool: ToolId): ToolSettings {
  return { ...DEFAULT_TOOL_SETTINGS, ...TOOL_DEFAULTS[tool] };
}

/** Starting settings for every tool (the workspace remembers changes per tool). */
export const DEFAULT_TOOL_SETTINGS_BY_TOOL = Object.fromEntries(
  TOOLS.map((t) => [t.id, defaultSettingsFor(t.id)])
) as Record<ToolId, ToolSettings>;

/** Tools that draw freehand ink through the DrawingEngine. */
export function isInkTool(tool: ToolId): tool is 'pen' | 'pencil' | 'highlighter' {
  return tool === 'pen' || tool === 'pencil' || tool === 'highlighter';
}
