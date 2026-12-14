/**
 * Faculty Studio shared data model.
 *
 * This file is the contract between the canvas/engine half (Person A) and the
 * workspace/persistence half (Person B). Change it only by agreement, in its own PR.
 *
 * Everything here is plain, JSON-serialisable data. Nothing derived (stroke outlines,
 * rendered images, thumbnails) is ever stored: it is rebuilt from these records.
 */

export const STUDIO_SCHEMA_VERSION = 1;

// ─── Geometry ───────────────────────────────────────────────────────────────

export interface Point {
  x: number;
  y: number;
}

/** Pan/zoom state. A world point w appears on screen at (w.x * scale + x, w.y * scale + y). */
export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

// ─── Board and page ─────────────────────────────────────────────────────────

export type PageBackground = 'plain' | 'dots' | 'grid' | 'ruled' | 'dark';

export interface BoardSettings {
  /** Default background for new pages. */
  background: PageBackground;
}

export interface Board {
  schemaVersion: number;
  id: string;
  ownerId: string;
  title: string;
  /** Page order. */
  pageIds: string[];
  settings: BoardSettings;
  /** Server revision; bumped on each accepted save. */
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface Page {
  id: string;
  boardId: string;
  title: string;
  /** Index in the board's page order. */
  position: number;
  background: PageBackground;
  /** Draw order is ascending `z`. */
  objects: CanvasObject[];
  revision: number;
}

/** A board with its pages, as loaded into the editor or exported as JSON. */
export interface BoardDocument {
  board: Board;
  pages: Page[];
}

// ─── Canvas objects ─────────────────────────────────────────────────────────

interface BaseObject {
  id: string;
  /** World position of the object's origin. */
  x: number;
  y: number;
  /** Degrees, clockwise. */
  rotation: number;
  z: number;
  locked: boolean;
}

export type InkTool = 'pen' | 'pencil' | 'highlighter';
export type SmoothingPreset = 'precise' | 'balanced' | 'smooth';

/** One raw input sample: [x, y, pressure], relative to the stroke's x/y. Pressure is 0..1. */
export type StrokePoint = [number, number, number];

export interface StrokeObject extends BaseObject {
  type: 'stroke';
  tool: InkTool;
  points: StrokePoint[];
  /** 'simulated' for mouse/touch (pressure from speed), 'real' for a stylus. */
  pressure: 'simulated' | 'real';
  color: string;
  /** Nominal width in world units. */
  size: number;
  opacity: number;
  preset: SmoothingPreset;
}

export type ShapeKind = 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'triangle' | 'diamond';

export interface ShapeObject extends BaseObject {
  type: 'shape';
  shape: ShapeKind;
  /** Bounding box size. For line/arrow, the end point is (x + width, y + height). */
  width: number;
  height: number;
  stroke: string;
  strokeWidth: number;
  fill: string | null;
  opacity: number;
}

export interface TextObject extends BaseObject {
  type: 'text';
  text: string;
  fontSize: number;
  color: string;
  /** Wrapping width; null means a single unwrapped line. */
  width: number | null;
}

export type CodeLanguage = 'c' | 'cpp' | 'java' | 'python' | 'javascript';

export interface CodeObject extends BaseObject {
  type: 'code';
  language: CodeLanguage;
  code: string;
  fontSize: number;
  theme: 'light' | 'dark';
  width: number;
  height: number;
}

export type FlowNodeKind = 'terminal' | 'process' | 'decision' | 'io';

export interface FlowNodeObject extends BaseObject {
  type: 'flowNode';
  kind: FlowNodeKind;
  label: string;
  width: number;
  height: number;
}

/** A connector. Ends attach to an object id (follows it when it moves) or a free world point. */
export type ConnectorEnd = { objectId: string } | { point: Point };

export interface FlowEdgeObject extends BaseObject {
  type: 'flowEdge';
  from: ConnectorEnd;
  to: ConnectorEnd;
  label: string;
}

export interface EquationObject extends BaseObject {
  type: 'equation';
  latex: string;
  fontSize: number;
  color: string;
}

export type DataStructureKind =
  | 'arrayCell'
  | 'listNode'
  | 'doublyListNode'
  | 'stack'
  | 'queue'
  | 'treeNode'
  | 'bstNode'
  | 'graphVertex';

export interface DataStructureNodeObject extends BaseObject {
  type: 'dsNode';
  kind: DataStructureKind;
  /** Cell values (one entry for single nodes; several for arrays, stacks and queues). */
  values: string[];
  label: string;
  width: number;
  height: number;
}

export interface DataStructureEdgeObject extends BaseObject {
  type: 'dsEdge';
  from: ConnectorEnd;
  to: ConnectorEnd;
  label: string;
  directed: boolean;
}

export type CanvasObject =
  | StrokeObject
  | ShapeObject
  | TextObject
  | CodeObject
  | FlowNodeObject
  | FlowEdgeObject
  | EquationObject
  | DataStructureNodeObject
  | DataStructureEdgeObject;

export type CanvasObjectType = CanvasObject['type'];

// ─── Commands (undo/redo and persistence) ───────────────────────────────────

/**
 * Every change to a page is a Command. The engine produces them, the history replays
 * them, and persistence saves the pages they touch. `before`/`after` are full object
 * snapshots so a command can be inverted without looking anything up.
 */
export type Command =
  | { kind: 'add'; pageId: string; objects: CanvasObject[] }
  | { kind: 'remove'; pageId: string; objects: CanvasObject[] }
  | { kind: 'update'; pageId: string; before: CanvasObject[]; after: CanvasObject[] }
  /** Several commands applied in order as one undo step (e.g. one eraser drag). */
  | { kind: 'batch'; pageId: string; commands: Command[] };

// ─── Tools and settings (the toolbar / settings panel are built from these) ─

export type ToolId =
  | 'select'
  | 'pan'
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'eraser'
  | 'shape'
  | 'arrow'
  | 'text'
  | 'code'
  | 'flowchart'
  | 'dataStructure'
  | 'laser';

export type ToolSettingKey =
  | 'color' | 'size' | 'opacity' | 'fill' | 'outline' | 'smoothing' | 'fontSize' | 'eraserMode' | 'shapeKind'
  | 'codeLanguage' | 'codeTheme' | 'dsKind' | 'flowKind';

export interface ToolSettings {
  color: string;
  size: number;
  opacity: number;
  fill: string | null;
  outline: string;
  smoothing: SmoothingPreset;
  fontSize: number;
  eraserMode: 'object' | 'partial';
  shapeKind: ShapeKind;
  codeLanguage: CodeLanguage;
  codeTheme: CodeObject['theme'];
  dsKind: DataStructureKind;
  flowKind: FlowNodeKind;
}

export interface ToolDefinition {
  id: ToolId;
  label: string;
  /** lucide-react icon name, e.g. 'PenLine'. */
  icon: string;
  /** Keyboard shortcut shown in tooltips; ' ' means hold Space. */
  shortcut: string;
  /** Which controls the settings panel shows for this tool. */
  settings: ToolSettingKey[];
  /** False until the engine implements the tool; the toolbar shows it disabled. */
  ready: boolean;
}

// ─── Canvas component contract ──────────────────────────────────────────────

/** Props of <WhiteboardCanvas>. Person A builds it; Person B hosts it in the workspace. */
export interface WhiteboardCanvasProps {
  page: Page;
  activeTool: ToolId;
  toolSettings: ToolSettings;
  /** Blocks drawing and editing but still allows panning and zooming (presentation mode). */
  readOnly?: boolean;
  onCommand: (command: Command) => void;
  onViewportChange?: (viewport: Viewport) => void;
  /** Called with the selected objects whenever the selection (or a selected object) changes. */
  onSelectionChange?: (selected: CanvasObject[]) => void;
  /** The canvas asks to switch tool, e.g. to Select after Ctrl+A or a paste. */
  onToolChange?: (tool: ToolId) => void;
}

/** Style change applied to the selection from the properties panel. */
export interface StylePatch {
  color?: string;
  fill?: string | null;
  size?: number;
  opacity?: number;
  fontSize?: number;
  codeLanguage?: CodeLanguage;
  codeTheme?: CodeObject['theme'];
}

/** Imperative handle of <WhiteboardCanvas> (via ref) for the top bar's zoom controls. */
export interface WhiteboardCanvasHandle {
  getViewport(): Viewport;
  setViewport(viewport: Viewport): void;
  /** Multiply the zoom, keeping the centre of the canvas fixed. */
  zoomBy(factor: number): void;
  resetZoom(): void;
  /** Zoom and pan so every object on the page is visible. */
  fitToScreen(): void;
  applyStyle(patch: StylePatch): void;
  deleteSelection(): void;
  duplicateSelection(): void;
  bringToFront(): void;
  sendToBack(): void;
  selectAll(): void;
  clearSelection(): void;
  /** The stroke being drawn right now, for crash recovery; null when not drawing. */
  getLiveStroke(): StrokeObject | null;
}

// ─── Validation (filled in by Person B for JSON import, task B7.2) ──────────

export type ValidationResult = { ok: true; document: BoardDocument } | { ok: false; errors: string[] };

export function validateBoard(input: unknown): ValidationResult {
  const doc = input as Partial<BoardDocument> | null;
  if (!doc || typeof doc !== 'object' || !doc.board || !Array.isArray(doc.pages)) {
    return { ok: false, errors: ['Not a Faculty Studio board file.'] };
  }
  // TODO(Person B, B7.2): full schema validation of every page and object.
  return { ok: true, document: doc as BoardDocument };
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}
