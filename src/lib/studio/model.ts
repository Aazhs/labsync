/**
 * Faculty Studio shared data model.
 *
 * This file is the contract between the canvas/engine half (Person A) and the
 * workspace/persistence half (Person B). Change it only by agreement, in its own PR.
 *
 * Everything here is plain, JSON-serialisable data. Nothing derived (stroke outlines,
 * rendered images, thumbnails) is ever stored: it is rebuilt from these records.
 */

/** Bump when the saved board shape changes; validateBoard() rejects newer files. */
export const SCHEMA_VERSION = 1;
export const STUDIO_SCHEMA_VERSION = SCHEMA_VERSION;

/** Logical page frame used for fitting, thumbnails, PNG and PDF export (16:9). */
export const PAGE_WIDTH = 1920;
export const PAGE_HEIGHT = 1080;

/** Content limit per page, mirrored by save_studio_page() in supabase/schema.sql. */
export const MAX_PAGE_CONTENT_BYTES = 2 * 1024 * 1024;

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

export const BACKGROUNDS = ['plain', 'dots', 'grid', 'ruled', 'dark'] as const;
export type BackgroundKind = (typeof BACKGROUNDS)[number];
export type PageBackground = BackgroundKind;

export interface BoardSettings {
  /** Background given to new pages. */
  defaultBackground: BackgroundKind;
}

export interface Board {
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

export const STROKE_TOOLS = ['pen', 'pencil', 'highlighter'] as const;
export type InkTool = (typeof STROKE_TOOLS)[number];
export type StrokeTool = InkTool;

export const SMOOTHING_PRESETS = ['precise', 'balanced', 'smooth'] as const;
export type SmoothingPreset = (typeof SMOOTHING_PRESETS)[number];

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

export const SHAPE_KINDS = ['rectangle', 'ellipse', 'triangle', 'diamond', 'line', 'arrow'] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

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

export const CODE_LANGUAGE_IDS = ['c', 'cpp', 'java', 'python', 'javascript'] as const;
export type CodeLanguage = (typeof CODE_LANGUAGE_IDS)[number];

export interface CodeObject extends BaseObject {
  type: 'code';
  language: CodeLanguage;
  code: string;
  fontSize: number;
  theme: 'light' | 'dark';
  width: number;
  height: number;
}

export const FLOW_NODE_KINDS = ['terminal', 'process', 'decision', 'io'] as const;
export type FlowNodeKind = (typeof FLOW_NODE_KINDS)[number];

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
  /** Source of truth: the equation is re-rendered from this when edited. */
  latex: string;
  /** Rendered MathJax SVG markup, kept so pages draw and export without MathJax. */
  svg: string;
  width: number;
  height: number;
  color: string;
}

export const DATA_STRUCTURE_KINDS = [
  'arrayCell', 'listNode', 'doublyListNode', 'stack', 'queue', 'treeNode', 'bstNode', 'graphVertex',
] as const;
export type DataStructureKind = (typeof DATA_STRUCTURE_KINDS)[number];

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

export const CANVAS_OBJECT_TYPES: readonly CanvasObjectType[] = [
  'stroke', 'shape', 'text', 'code', 'flowNode', 'flowEdge', 'equation', 'dsNode', 'dsEdge',
];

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

/** Applies a command to a page's object list without mutating it. Keeps ascending z order. */
export function applyCommandToObjects(objects: CanvasObject[], cmd: Command): CanvasObject[] {
  switch (cmd.kind) {
    case 'add': {
      const ids = new Set(cmd.objects.map((o) => o.id));
      return sortByZ([...objects.filter((o) => !ids.has(o.id)), ...cmd.objects]);
    }
    case 'remove': {
      const ids = new Set(cmd.objects.map((o) => o.id));
      return objects.filter((o) => !ids.has(o.id));
    }
    case 'update': {
      const next = new Map(cmd.after.map((o) => [o.id, o]));
      return sortByZ(objects.map((o) => next.get(o.id) ?? o));
    }
    case 'batch':
      return cmd.commands.reduce(applyCommandToObjects, objects);
  }
}

function sortByZ(objects: CanvasObject[]): CanvasObject[] {
  return objects.every((o, i) => i === 0 || objects[i - 1].z <= o.z)
    ? objects
    : [...objects].sort((a, b) => a.z - b.z);
}

/** Every object a command adds or changes (its final state), in order. */
export function objectsAfter(cmd: Command): CanvasObject[] {
  switch (cmd.kind) {
    case 'add': return cmd.objects;
    case 'update': return cmd.after;
    case 'remove': return [];
    case 'batch': return cmd.commands.flatMap(objectsAfter);
  }
}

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
  | 'laser'
  | 'equation';

export type ToolSettingKey =
  | 'color' | 'size' | 'opacity' | 'fill' | 'outline' | 'smoothing' | 'fontSize' | 'eraserMode' | 'shapeKind'
  | 'codeLanguage' | 'codeTheme' | 'dsKind' | 'flowKind';

export interface ToolSettings {
  color: string;
  size: number;
  opacity: number;
  fill: string | null;
  /** Draw the shape outline (shapes with a fill can turn it off). */
  outline: boolean;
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
  /** Single key shown in tooltips and the shortcut panel; 'Space' means hold Space. */
  shortcut: string;
  /** Which controls the settings panel shows for this tool. */
  settings: ToolSettingKey[];
  /** False until the engine implements the tool; the toolbar shows it disabled. */
  ready: boolean;
}

// ─── Canvas component contract ──────────────────────────────────────────────

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** Props of <WhiteboardCanvas>. Person A builds it; Person B hosts it in the workspace. */
export interface WhiteboardCanvasProps {
  page: Page;
  activeTool: ToolId;
  toolSettings: ToolSettings;
  /**
   * Controlled viewport. When given, the canvas follows it whenever it changes and
   * reports its own pans and zooms through onViewportChange.
   */
  viewport?: Viewport;
  /** Blocks drawing and editing but still allows panning and zooming (presentation mode). */
  readOnly?: boolean;
  /** Tools still allowed while readOnly (presentation mode: laser, pen). */
  allowedTools?: ToolId[];
  onCommand: (command: Command) => void;
  onViewportChange?: (viewport: Viewport) => void;
  /** Selected object ids. When given, the canvas follows it (e.g. cleared on a tool change). */
  selection?: string[];
  /** Called with the selected ids whenever the selection changes. */
  onSelectionChange?: (ids: string[]) => void;
  /** The canvas asks to switch tool, e.g. to Select after Ctrl+A or a paste. */
  onToolChange?: (tool: ToolId) => void;
  /** Asks the host to open an editor the host owns (equations). */
  onEditObject?: (obj: CanvasObject) => void;
  /** A click with a tool the host handles itself ('equation'), in page coordinates. */
  onPlace?: (tool: ToolId, point: Point) => void;
  /** The stroke being drawn (null when it ends), for crash recovery. */
  onLiveStroke?: (stroke: StrokeObject | null) => void;
  /** Imperative handle (React 19 ref prop). */
  ref?: import('react').Ref<WhiteboardCanvasHandle>;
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

// ─── Rendering and store contracts ──────────────────────────────────────────

export interface RenderPageOptions {
  /** Output pixels per page unit (1 = 1920x1080). */
  scale: number;
  /** Overrides the page's own background. */
  background?: BackgroundKind;
}

/** A's off-screen renderer: draws a page frame without any interface. */
export type RenderPage = (page: Page, options: RenderPageOptions) => Promise<HTMLCanvasElement>;

/** A's store. B's autosave listens to onCommitted; B loads boards with loadBoard. */
export interface StudioStore {
  applyCommand(cmd: Command): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  setActivePage(pageId: string): void;
  getActivePageId(): string | null;
  loadBoard(board: Board, pages: Page[]): void;
  getPage(pageId: string): Page | undefined;
  /** Adds a page (e.g. a new or duplicated page) without touching history. */
  addPage(page: Page): void;
  /** Removes a page and its undo history. */
  removePage(pageId: string): void;
  /** Replaces a page's non-object fields (title, background, position) without history. */
  patchPage(pageId: string, patch: Partial<Omit<Page, 'id' | 'objects'>>): void;
  /** Called after every command (including undo/redo) is committed. Returns unsubscribe. */
  onCommitted(listener: (cmd: Command) => void): () => void;
  /** Called on any state change, for re-rendering. Returns unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** The stroke being drawn right now, not yet committed. */
  getLiveStroke(): StrokeObject | null;
  setLiveStroke(stroke: StrokeObject | null): void;
}

// ─── Board files (JSON export/import) ───────────────────────────────────────

export interface BoardFile {
  schemaVersion: number;
  app: 'labsync-faculty-studio';
  exportedAt: string;
  board: Board;
  pages: Page[];
}

export type ValidationResult = { ok: true; file: BoardFile } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const oneOf = (list: readonly string[], v: unknown) => isStr(v) && list.includes(v);
const isEnd = (v: unknown) =>
  isObj(v) && (isStr(v.objectId) ? Boolean(v.objectId) : isObj(v.point) && isNum(v.point.x) && isNum(v.point.y));

function objectError(o: unknown, where: string): string | null {
  if (!isObj(o)) return `${where} is not an object`;
  if (!isStr(o.id) || !o.id) return `${where} has no id`;
  for (const k of ['x', 'y', 'rotation', 'z'] as const) if (!isNum(o[k])) return `${where} has an invalid ${k}`;
  if (typeof o.locked !== 'boolean') return `${where} has an invalid locked flag`;
  const box = isNum(o.width) && isNum(o.height);
  switch (o.type) {
    case 'stroke':
      if (!Array.isArray(o.points) || !o.points.every((p) => Array.isArray(p) && p.length === 3 && p.every(isNum)))
        return `${where} has invalid stroke points`;
      if (!oneOf(STROKE_TOOLS, o.tool)) return `${where} has an unknown stroke tool`;
      if (!isStr(o.color) || !isNum(o.size) || !isNum(o.opacity)) return `${where} has invalid stroke style`;
      if (!oneOf(SMOOTHING_PRESETS, o.preset)) return `${where} has an unknown preset`;
      return null;
    case 'shape':
      if (!oneOf(SHAPE_KINDS, o.shape)) return `${where} has an unknown shape`;
      if (!box || !isStr(o.stroke) || !isNum(o.strokeWidth) || !isNum(o.opacity)) return `${where} has invalid shape fields`;
      if (o.fill !== null && !isStr(o.fill)) return `${where} has an invalid fill`;
      return null;
    case 'text':
      return isStr(o.text) && (o.width === null || isNum(o.width)) && isNum(o.fontSize) && isStr(o.color)
        ? null
        : `${where} has invalid text fields`;
    case 'code':
      return isStr(o.code) && oneOf(CODE_LANGUAGE_IDS, o.language) && box && isNum(o.fontSize) && (o.theme === 'light' || o.theme === 'dark')
        ? null
        : `${where} has invalid code fields`;
    case 'flowNode':
      if (!oneOf(FLOW_NODE_KINDS, o.kind)) return `${where} has an unknown flowchart shape`;
      return isStr(o.label) && box ? null : `${where} has invalid flowchart node fields`;
    case 'flowEdge':
    case 'dsEdge':
      return isEnd(o.from) && isEnd(o.to) && isStr(o.label) ? null : `${where} has invalid connector fields`;
    case 'equation':
      return isStr(o.latex) && isStr(o.svg) && box && isStr(o.color) ? null : `${where} has invalid equation fields`;
    case 'dsNode':
      if (!oneOf(DATA_STRUCTURE_KINDS, o.kind)) return `${where} has an unknown data-structure kind`;
      return Array.isArray(o.values) && o.values.every(isStr) && isStr(o.label) && box
        ? null
        : `${where} has invalid data-structure fields`;
    default:
      return `${where} has an unknown type "${String(o.type)}"`;
  }
}

/** Checks the shape of a single page. Returns an error message, or null when valid. */
export function pageError(p: unknown, where = 'Page'): string | null {
  if (!isObj(p)) return `${where} is not an object`;
  if (!isStr(p.id) || !p.id) return `${where} has no id`;
  if (!isStr(p.boardId)) return `${where} has no board id`;
  if (!isStr(p.title)) return `${where} has no title`;
  if (!isNum(p.position)) return `${where} has an invalid position`;
  if (!oneOf(BACKGROUNDS, p.background)) return `${where} has an unknown background`;
  if (!isNum(p.revision)) return `${where} has an invalid revision`;
  if (!Array.isArray(p.objects)) return `${where} has no object list`;
  const ids = new Set<string>();
  for (let i = 0; i < p.objects.length; i++) {
    const err = objectError(p.objects[i], `${where}, object ${i + 1}`);
    if (err) return err;
    const id = (p.objects[i] as { id: string }).id;
    if (ids.has(id)) return `${where} has two objects with the id "${id}"`;
    ids.add(id);
  }
  return null;
}

/**
 * Checks an untrusted value (e.g. a parsed JSON file) and returns a typed BoardFile,
 * or a message a teacher can understand.
 */
export function validateBoard(data: unknown): ValidationResult {
  const fail = (error: string): ValidationResult => ({ ok: false, error });
  if (!isObj(data)) return fail('This file is not a Faculty Studio board.');
  if (data.app !== 'labsync-faculty-studio') return fail('This file is not a Faculty Studio board.');
  if (!isNum(data.schemaVersion)) return fail('The file has no schema version.');
  if (data.schemaVersion > SCHEMA_VERSION)
    return fail('This board was saved by a newer version of Faculty Studio. Update LabSync and try again.');

  const b = data.board;
  if (!isObj(b)) return fail('The file has no board.');
  if (!isStr(b.id) || !b.id) return fail('The board has no id.');
  if (!isStr(b.title)) return fail('The board has no title.');
  if (!Array.isArray(b.pageIds) || !b.pageIds.every(isStr)) return fail('The board has an invalid page list.');
  if (!isObj(b.settings) || !oneOf(BACKGROUNDS, b.settings.defaultBackground)) return fail('The board has invalid settings.');
  if (!isNum(b.revision)) return fail('The board has an invalid revision.');

  if (!Array.isArray(data.pages) || data.pages.length === 0) return fail('The board has no pages.');
  for (let i = 0; i < data.pages.length; i++) {
    const err = pageError(data.pages[i], `Page ${i + 1}`);
    if (err) return fail(`${err}.`);
    if ((data.pages[i] as Page).boardId !== b.id) return fail(`Page ${i + 1} belongs to a different board.`);
  }
  const pageIds = (data.pages as Page[]).map((p) => p.id);
  if (new Set(pageIds).size !== pageIds.length) return fail('The board has two pages with the same id.');
  const listed = b.pageIds as string[];
  if (listed.length !== pageIds.length || !listed.every((id) => pageIds.includes(id)))
    return fail("The board's page list does not match its pages.");

  return { ok: true, file: data as unknown as BoardFile };
}

// ─── Small helpers both halves use ──────────────────────────────────────────

export function newId(prefix = ''): string {
  const id =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${id}` : id;
}
