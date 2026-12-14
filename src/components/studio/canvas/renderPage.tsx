'use client';

import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import Konva from 'konva';
import { Layer, Rect, Stage } from 'react-konva';
import { isEdge, objectBounds, unionBounds, type Bounds } from '@/lib/studio/geometry';
import type { CanvasObject, Page } from '@/lib/studio/model';
import ObjectNode, { type Fonts } from './nodes/ObjectNode';

/**
 * Draws a page off-screen, without any interface (no selection, cursors or laser), for
 * PNG/PDF export and page thumbnails (Person B, tasks B6.2 and B7.2). Works for any
 * page, open or not. Uses the same renderers as the live canvas, so output matches.
 */

export interface RenderPageOptions {
  /** Output pixels per world unit. 1 = screen size, 2–3 for crisp exports. Default 2. */
  scale?: number;
  /** World area to draw. Defaults to everything on the page plus `padding`. */
  area?: Bounds;
  /** Space around the content when `area` isn't given. Default 32. */
  padding?: number;
  /** Fill with the page colour (true) or leave transparent (false). Default true. */
  background?: boolean;
  /** Size of an empty page's output, in world units. Default 1280×720. */
  emptySize?: { width: number; height: number };
}

const PAGE_COLOURS: Record<Page['background'], string> = { plain: '#ffffff', dots: '#ffffff', grid: '#ffffff', ruled: '#ffffff', dark: '#1d2422' };

function pageFonts(): Fonts {
  const sans = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const plexMono = getComputedStyle(document.documentElement).getPropertyValue('--font-plex-mono').trim();
  return { sans, mono: `${plexMono ? `${plexMono}, ` : ''}ui-monospace, Menlo, monospace` };
}

/** The world area a page's content covers (for export framing). */
export function pageContentBounds(page: Page, padding = 32): Bounds | null {
  const byId = new Map<string, CanvasObject>(page.objects.map((o) => [o.id, o]));
  const b = unionBounds(page.objects.map((o) => objectBounds(o, byId)));
  return b && { x: b.x - padding, y: b.y - padding, width: b.width + padding * 2, height: b.height + padding * 2 };
}

export async function renderPage(page: Page, opts: RenderPageOptions = {}): Promise<HTMLCanvasElement> {
  const scale = opts.scale ?? 2;
  const empty = opts.emptySize ?? { width: 1280, height: 720 };
  const area = opts.area ?? pageContentBounds(page, opts.padding ?? 32) ?? { x: 0, y: 0, ...empty };
  await document.fonts?.ready;

  const fonts = pageFonts();
  const byId = new Map<string, CanvasObject>(page.objects.map((o) => [o.id, o]));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;';
  document.body.appendChild(host);
  const root = createRoot(host);
  let stage: Konva.Stage | null = null;
  try {
    flushSync(() => {
      root.render(
        <Stage
          ref={(s) => {
            stage = s;
          }}
          width={Math.max(1, Math.ceil(area.width))}
          height={Math.max(1, Math.ceil(area.height))}
          x={-area.x}
          y={-area.y}
          listening={false}
        >
          <Layer listening={false}>
            {opts.background !== false && (
              <Rect x={area.x} y={area.y} width={area.width} height={area.height} fill={PAGE_COLOURS[page.background]} />
            )}
            {page.objects.map((o) => (
              <ObjectNode key={o.id} object={o} byId={isEdge(o) ? byId : undefined} fonts={fonts} />
            ))}
          </Layer>
        </Stage>,
      );
    });
    if (!stage) throw new Error('Could not render the page.');
    const s = stage as Konva.Stage;
    s.draw();
    return s.toCanvas({ pixelRatio: scale });
  } finally {
    root.unmount();
    host.remove();
  }
}

/** Renders a page to a PNG blob. */
export async function renderPagePng(page: Page, opts: RenderPageOptions = {}): Promise<Blob> {
  const canvas = await renderPage(page, opts);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'),
  );
}
