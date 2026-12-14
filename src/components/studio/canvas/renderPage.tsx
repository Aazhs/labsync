'use client';

import { createRoot } from 'react-dom/client';
import Konva from 'konva';
import { Layer, Rect, Stage } from 'react-konva';
import { isEdge, objectBounds, unionBounds, type Bounds } from '@/lib/studio/geometry';
import { backgroundSvg } from '@/lib/studio/backgrounds';
import { preloadEquations } from '@/lib/studio/equationImages';
import { PAGE_HEIGHT, PAGE_WIDTH, type CanvasObject, type Page, type RenderPage } from '@/lib/studio/model';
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
  await preloadEquations(page.objects);

  const fonts = pageFonts();
  const byId = new Map<string, CanvasObject>(page.objects.map((o) => [o.id, o]));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;';
  document.body.appendChild(host);
  const root = createRoot(host);
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  try {
    // Rendered asynchronously (no flushSync), so it never runs inside another React
    // render, e.g. the live canvas re-rendering while a thumbnail is drawn.
    const stage = await new Promise<Konva.Stage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not render the page.')), 15000);
      root.render(
        <Stage
          ref={(s) => {
            if (s) {
              clearTimeout(timer);
              resolve(s);
            }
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
    // The Stage draws its children in its own commit; let that finish.
    for (let i = 0; i < 50 && !stage.getLayers().length; i++) await tick();
    await tick();
    stage.draw();
    return stage.toCanvas({ pixelRatio: scale });
  } finally {
    // Unmount outside any React work, too.
    setTimeout(() => {
      root.unmount();
      host.remove();
    }, 0);
  }
}

/** Renders a page to a PNG blob. */
export async function renderPagePng(page: Page, opts: RenderPageOptions = {}): Promise<Blob> {
  const canvas = await renderPage(page, opts);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'),
  );
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not draw this page background.'));
    img.src = url;
  });
}

/**
 * The workspace's renderer (RenderPage in model.ts): the 1920x1080 page frame with its
 * patterned background, for thumbnails, PNG and PDF export.
 */
export const renderPageFrame: RenderPage = async (page, options) => {
  const scale = Math.max(0.05, options.scale);
  const out = document.createElement('canvas');
  out.width = Math.round(PAGE_WIDTH * scale);
  out.height = Math.round(PAGE_HEIGHT * scale);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  const bg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${out.width}" height="${out.height}" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">` +
    backgroundSvg(options.background ?? page.background, PAGE_WIDTH, PAGE_HEIGHT) +
    '</svg>';
  const url = URL.createObjectURL(new Blob([bg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    ctx.drawImage(await loadImage(url), 0, 0, out.width, out.height);
  } finally {
    URL.revokeObjectURL(url);
  }

  if (page.objects.length) {
    const objects = await renderPage(page, {
      scale,
      area: { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT },
      background: false,
    });
    ctx.drawImage(objects, 0, 0, out.width, out.height);
  }
  return out;
};
