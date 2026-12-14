// ============================================================================
// Faculty Studio — shared data model and interfaces (S2 + S3)
//
// This file is owned by BOTH halves of the Studio build. Change it only by
// agreement, in its own small pull request.
//
//   Person A (canvas & engine) produces Commands and renders pages.
//   Person B (workspace, data & delivery) saves Commands and hosts the canvas.
//
// Everything that crosses that seam is typed here.
// ============================================================================

/** Bump when the saved board shape changes; validateBoard() rejects newer files. */
export const SCHEMA_VERSION = 1;

/** Logical page size used for thumbnails, PNG and PDF export (16:9). */
export const PAGE_WIDTH = 1920;
export const PAGE_HEIGHT = 1080;

/** Content limit per page, mirrored by save_studio_page() in supabase/schema.sql. */
export const MAX_PAGE_CONTENT_BYTES = 2 * 1024 * 1024;

// ─── Boards and pages ───────────────────────────────────────────────────────

export const BACKGROUNDS = ['plain', 'dots', 'grid', 'ruled', 'dark'] as const;
export type BackgroundKind = (typeof BACKGROUNDS)[number];

export interface BoardSettings {
  /** Background given to new pages. */
  defaultBackground: BackgroundKind;
}

export interface Board {
  id: string;
  ownerId: string;
  title: string;
  /** Page ids in display order. */
  pageIds: string[];
  settings: BoardSettings;
  /** Increases on every saved change to the board row (title, page order, settings). */
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface Page {
  id: string;
  boardId: string;
  title: string;
  /** 0-based position within the board; kept in step with Board.pageIds. */
  position: number;
  background: BackgroundKind;
  objects: CanvasObject[];
  /** Server revision this content is based on; save_studio_page() increases it. */
  revision: number;
}

// ─── Canvas objects (tagged union on `type`) ────────────────────────────────

interface BaseObject {
  id: string;
  x: number;
  y: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** Stacking order; higher draws on top. */
  z: number;
  locked: boolean;
}

export const STROKE_TOOLS = ['pen', 'pencil', 'highlighter'] as const;
export type StrokeTool = (typeof STROKE_TOOLS)[number];

export const SMOOTHING_PRESETS = ['precise', 'balanced', 'smooth'] as const;
export type SmoothingPreset = (typeof SMOOTHING_PRESETS)[number];

/** Raw input point: [x, y, pressure 0..1], relative to the stroke's x/y. */
export type StrokePoint = [number, number, number];

export interface StrokeObject extends BaseObject {
  type: 'stroke';
  /** The outline is never saved; it is rebuilt from these points. */
  points: StrokePoint[];
  tool: StrokeTool;
  color: string;
  size: number;
  opacity: number;
  preset: SmoothingPreset;
}

export const SHAPE_KINDS = ['rect', 'ellipse', 'line', 'arrow', 'triangle', 'diamond'] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

export interface ShapeObject extends BaseObject {
  type: 'shape';
  shape: ShapeKind;
  width: number;
  height: number;
  stroke: string;
  /** null = no fill. */
  fill: string | null;
  strokeWidth: number;
  opacity: number;
}

export interface TextObject extends BaseObject {
  type: 'text';
  text: string;
  width: number;
  fontSize: number;
  color: string;
  bold?: boolean;
}

export interface CodeObject extends BaseObject {
  type: 'code';
  code: string;
  language: string;
  width: number;
  height: number;
  fontSize: number;
}

export const FLOW_NODE_SHAPES = ['process', 'decision', 'terminal', 'io'] as const;
export type FlowNodeShape = (typeof FLOW_NODE_SHAPES)[number];

export interface FlowNodeObject extends BaseObject {
  type: 'flowNode';
  shape: FlowNodeShape;
  label: string;
  width: number;
  height: number;
  fill: string;
  stroke: string;
}

export interface FlowEdgeObject extends BaseObject {
  type: 'flowEdge';
  /** Ids of flowNode objects on the same page. */
  from: string;
  to: string;
  label?: string;
  color: string;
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

export const DS_NODE_KINDS = ['array', 'listNode', 'treeNode', 'stack', 'queue'] as const;
export type DsNodeKind = (typeof DS_NODE_KINDS)[number];

export interface DsNodeObject extends BaseObject {
  type: 'dsNode';
  kind: DsNodeKind;
  /** Cell values (array/stack/queue) or a single value (list/tree node). */
  values: string[];
  width: number;
  height: number;
  color: string;
}

export interface DsEdgeObject extends BaseObject {
  type: 'dsEdge';
  from: string;
  to: string;
  color: string;
}

export type CanvasObject =
  | StrokeObject
  | ShapeObject
  | TextObject
  | CodeObject
  | FlowNodeObject
  | FlowEdgeObject
  | EquationObject
  | DsNodeObject
  | DsEdgeObject;

export type CanvasObjectType = CanvasObject['type'];

export const CANVAS_OBJECT_TYPES: readonly CanvasObjectType[] = [
  'stroke', 'shape', 'text', 'code', 'flowNode', 'flowEdge', 'equation', 'dsNode', 'dsEdge',
];

// ─── Commands: the handover between A (produces) and B (saves) ──────────────

export type CommandKind = 'add' | 'update' | 'remove';

export interface Command {
  kind: CommandKind;
  pageId: string;
  /** null for 'add'. */
  before: CanvasObject | null;
  /** null for 'remove'. */
  after: CanvasObject | null;
}

/** Applies a command to a page's object list without mutating it. */
export function applyCommandToObjects(objects: CanvasObject[], cmd: Command): CanvasObject[] {
  switch (cmd.kind) {
    case 'add':
      return cmd.after ? [...objects.filter((o) => o.id !== cmd.after!.id), cmd.after] : objects;
    case 'update':
      return cmd.after ? objects.map((o) => (o.id === cmd.after!.id ? cmd.after! : o)) : objects;
    case 'remove': {
      const id = cmd.before?.id;
      return id ? objects.filter((o) => o.id !== id) : objects;
    }
  }
}

/** The command that undoes `cmd`. */
export function invertCommand(cmd: Command): Command {
  const kind: CommandKind = cmd.kind === 'add' ? 'remove' : cmd.kind === 'remove' ? 'add' : 'update';
  return { kind, pageId: cmd.pageId, before: cmd.after, after: cmd.before };
}

// ─── Tools (registry owned by A; toolbar and settings panel built by B) ─────

export const TOOL_IDS = [
  'select', 'pan', 'pen', 'pencil', 'highlighter', 'eraser', 'shape', 'text', 'laser', 'equation',
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export type ToolSettingKey = 'color' | 'size' | 'opacity' | 'fill' | 'outline' | 'preset' | 'shape';

export interface ToolDefinition {
  id: ToolId;
  name: string;
  /** lucide-react icon name, e.g. 'PenLine'. */
  icon: string;
  /** Single key, shown in tooltips and the shortcut panel. */
  shortcut: string;
  /** Which settings the panel shows for this tool. */
  settings: ToolSettingKey[];
}

export interface ToolSettings {
  color: string;
  size: number;
  opacity: number;
  /** Fill colour for shapes; null = no fill. */
  fill: string | null;
  /** Draw the shape outline. */
  outline: boolean;
  preset: SmoothingPreset;
  shape: ShapeKind;
}

// ─── Canvas host contract ───────────────────────────────────────────────────

export interface Viewport {
  /** Screen position of page origin, in CSS pixels. */
  x: number;
  y: number;
  /** 1 = 100 %. */
  scale: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** Props of A's WhiteboardCanvas, hosted by B's TeachingWorkspace. */
export interface WhiteboardCanvasProps {
  page: Page;
  activeTool: ToolId;
  toolSettings: ToolSettings;
  viewport: Viewport;
  readOnly: boolean;
  /** Tools still allowed while readOnly (presentation mode: laser, pen). */
  allowedTools?: ToolId[];
  onCommand: (cmd: Command) => void;
  onViewportChange: (v: Viewport) => void;
  /** Asks the host to open an editor for an object (e.g. double-clicking an equation). */
  onEditObject?: (obj: CanvasObject) => void;
  /** Selected object ids (select tool). The host deletes them on Delete. */
  selection?: string[];
  onSelectionChange?: (ids: string[]) => void;
  /** A click with a tool the host handles itself (e.g. 'equation'), in page coordinates. */
  onPlace?: (tool: ToolId, point: { x: number; y: number }) => void;
  /** Called with the stroke being drawn (null when it ends), for crash recovery. */
  onLiveStroke?: (stroke: StrokeObject | null) => void;
}

export interface RenderPageOptions {
  /** Output pixels per page unit (1 = 1920x1080). */
  scale: number;
  /** Overrides the page's own background. */
  background?: BackgroundKind;
}

/** A's off-screen renderer: draws a page without any interface. */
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

function objectError(o: unknown, where: string): string | null {
  if (!isObj(o)) return `${where} is not an object`;
  if (!isStr(o.id) || !o.id) return `${where} has no id`;
  for (const k of ['x', 'y', 'rotation', 'z'] as const) if (!isNum(o[k])) return `${where} has an invalid ${k}`;
  if (typeof o.locked !== 'boolean') return `${where} has an invalid locked flag`;
  switch (o.type) {
    case 'stroke':
      if (!Array.isArray(o.points) || !o.points.every((p) => Array.isArray(p) && p.length === 3 && p.every(isNum)))
        return `${where} has invalid stroke points`;
      if (!(STROKE_TOOLS as readonly unknown[]).includes(o.tool)) return `${where} has an unknown stroke tool`;
      if (!isStr(o.color) || !isNum(o.size) || !isNum(o.opacity)) return `${where} has invalid stroke style`;
      if (!(SMOOTHING_PRESETS as readonly unknown[]).includes(o.preset)) return `${where} has an unknown preset`;
      return null;
    case 'shape':
      if (!(SHAPE_KINDS as readonly unknown[]).includes(o.shape)) return `${where} has an unknown shape`;
      if (!isNum(o.width) || !isNum(o.height) || !isStr(o.stroke) || !isNum(o.strokeWidth) || !isNum(o.opacity))
        return `${where} has invalid shape fields`;
      if (o.fill !== null && !isStr(o.fill)) return `${where} has an invalid fill`;
      return null;
    case 'text':
      return isStr(o.text) && isNum(o.width) && isNum(o.fontSize) && isStr(o.color) ? null : `${where} has invalid text fields`;
    case 'code':
      return isStr(o.code) && isStr(o.language) && isNum(o.width) && isNum(o.height) && isNum(o.fontSize)
        ? null
        : `${where} has invalid code fields`;
    case 'flowNode':
      if (!(FLOW_NODE_SHAPES as readonly unknown[]).includes(o.shape)) return `${where} has an unknown flowchart shape`;
      return isStr(o.label) && isNum(o.width) && isNum(o.height) && isStr(o.fill) && isStr(o.stroke)
        ? null
        : `${where} has invalid flowchart node fields`;
    case 'flowEdge':
    case 'dsEdge':
      return isStr(o.from) && isStr(o.to) && isStr(o.color) ? null : `${where} has invalid connector fields`;
    case 'equation':
      return isStr(o.latex) && isStr(o.svg) && isNum(o.width) && isNum(o.height) && isStr(o.color)
        ? null
        : `${where} has invalid equation fields`;
    case 'dsNode':
      if (!(DS_NODE_KINDS as readonly unknown[]).includes(o.kind)) return `${where} has an unknown data-structure kind`;
      return Array.isArray(o.values) && o.values.every(isStr) && isNum(o.width) && isNum(o.height) && isStr(o.color)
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
  if (!(BACKGROUNDS as readonly unknown[]).includes(p.background)) return `${where} has an unknown background`;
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
  if (!isObj(b.settings) || !(BACKGROUNDS as readonly unknown[]).includes(b.settings.defaultBackground))
    return fail('The board has invalid settings.');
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

/** Axis-aligned bounds of an object in page coordinates (ignores rotation). */
export function objectBounds(o: CanvasObject): { x: number; y: number; width: number; height: number } {
  switch (o.type) {
    case 'stroke': {
      if (!o.points.length) return { x: o.x, y: o.y, width: 0, height: 0 };
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [px, py] of o.points) {
        minX = Math.min(minX, px); minY = Math.min(minY, py);
        maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
      }
      const pad = o.size / 2;
      return { x: o.x + minX - pad, y: o.y + minY - pad, width: maxX - minX + o.size, height: maxY - minY + o.size };
    }
    case 'text':
      return { x: o.x, y: o.y, width: o.width, height: o.fontSize * 1.3 * Math.max(1, o.text.split('\n').length) };
    case 'flowEdge':
    case 'dsEdge':
      return { x: o.x, y: o.y, width: 0, height: 0 };
    default:
      return { x: o.x, y: o.y, width: o.width, height: o.height };
  }
}
