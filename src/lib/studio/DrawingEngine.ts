import { newId, type InkTool, type Point, type SmoothingPreset, type StrokeObject, type StrokePoint } from './model';
import { normaliseStroke } from './strokes';

/**
 * Freehand input pipeline.
 *
 * Pointer samples go into a mutable buffer, never React state. Redraws are batched to
 * one per animation frame through `onFrame`, and a finished stroke is handed to
 * `onCommit` exactly once. The engine knows nothing about React or Konva; the canvas
 * component routes pointer events to it and draws what it reports.
 */

/** The subset of PointerEvent the engine reads (lets tests pass plain objects). */
export interface PointerSample {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  pressure: number;
  getCoalescedEvents?: () => PointerSample[];
}

export interface InkSettings {
  tool: InkTool;
  color: string;
  size: number;
  opacity: number;
  preset: SmoothingPreset;
}

export interface DrawingEngineOptions {
  /** Converts a client (viewport) position to a world position. */
  toWorld: (clientX: number, clientY: number) => Point;
  /** Called at most once per frame with the stroke in progress (world coordinates), or null when it ends. */
  onFrame: (live: StrokeObject | null) => void;
  /** Called once per finished stroke, normalised so x/y is its top-left. */
  onCommit: (stroke: StrokeObject) => void;
  requestFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

/** Samples closer than this (world units) to the previous one are dropped. */
const MIN_SAMPLE_DISTANCE = 0.05;

export class DrawingEngine {
  private live: StrokeObject | null = null;
  private pointerId: number | null = null;
  private frame: number | null = null;
  private readonly requestFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;

  constructor(private readonly opts: DrawingEngineOptions) {
    this.requestFrame = opts.requestFrame ?? ((cb) => requestAnimationFrame(cb));
    this.cancelFrame = opts.cancelFrame ?? ((id) => cancelAnimationFrame(id));
  }

  get drawing(): boolean {
    return this.live !== null;
  }

  begin(e: PointerSample, settings: InkSettings): void {
    if (this.live) this.cancel();
    const realPressure = e.pointerType === 'pen' && e.pressure > 0;
    this.pointerId = e.pointerId;
    this.live = {
      id: newId(),
      type: 'stroke',
      x: 0,
      y: 0,
      rotation: 0,
      z: 0,
      locked: false,
      tool: settings.tool,
      points: [],
      pressure: realPressure ? 'real' : 'simulated',
      color: settings.color,
      size: settings.size,
      opacity: settings.opacity,
      preset: settings.preset,
    };
    this.addSample(e);
    this.schedule();
  }

  move(e: PointerSample): void {
    if (!this.live || e.pointerId !== this.pointerId) return;
    const coalesced = e.getCoalescedEvents?.();
    if (coalesced && coalesced.length > 0) {
      for (const sample of coalesced) this.addSample(sample);
    } else {
      this.addSample(e);
    }
    this.schedule();
  }

  /** Finishes the stroke and commits it. Returns the committed stroke, if any. */
  end(e?: PointerSample): StrokeObject | null {
    if (!this.live || (e && e.pointerId !== this.pointerId)) return null;
    if (e) this.addSample(e);
    const stroke = normaliseStroke(this.live);
    this.reset();
    this.opts.onCommit(stroke);
    return stroke;
  }

  /** Abandons the stroke in progress without committing it (e.g. a second finger touched down). */
  cancel(): void {
    if (!this.live) return;
    this.reset();
  }

  /** A normalised copy of the stroke in progress, for crash recovery. */
  getLiveStroke(): StrokeObject | null {
    return this.live && this.live.points.length > 0 ? normaliseStroke(this.live) : null;
  }

  dispose(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
    this.live = null;
    this.pointerId = null;
  }

  private addSample(e: PointerSample): void {
    const live = this.live!;
    const { x, y } = this.opts.toWorld(e.clientX, e.clientY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const pressure = live.pressure === 'real' ? clamp01(e.pressure) : 0.5;
    const last = live.points[live.points.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < MIN_SAMPLE_DISTANCE) {
      // Same spot: keep the higher stylus pressure but don't add a point.
      if (pressure > last[2]) last[2] = pressure;
      return;
    }
    live.points.push([x, y, pressure] as StrokePoint);
  }

  private schedule(): void {
    if (this.frame !== null) return;
    this.frame = this.requestFrame(() => {
      this.frame = null;
      this.opts.onFrame(this.live);
    });
  }

  private reset(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
    this.live = null;
    this.pointerId = null;
    this.opts.onFrame(null);
  }
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
