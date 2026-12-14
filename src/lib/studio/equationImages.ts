import type { EquationObject } from './model';

/**
 * Equations are stored as MathJax SVG (colour = currentColor). The canvas draws them as
 * images; this caches one decoded image per svg/colour/size so pages redraw cheaply.
 */

const cache = new Map<string, { img: HTMLImageElement; ready: Promise<HTMLImageElement> }>();
const MAX_ENTRIES = 300;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** The equation's SVG as a standalone document with its colour and size applied. */
export function equationSvgDocument(o: Pick<EquationObject, 'svg' | 'color' | 'width' | 'height'>): string {
  let svg = o.svg.replace(/currentColor/g, esc(o.color));
  svg = svg.replace(/^\s*<svg\b([^>]*)>/, (_m, attrs: string) => {
    let cleaned = attrs.replace(/\s(width|height|x|y|style)="[^"]*"/g, '');
    if (!/\sxmlns=/.test(cleaned)) cleaned += ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${cleaned} width="${o.width}" height="${o.height}" style="color:${esc(o.color)}">`;
  });
  return svg;
}

function key(o: Pick<EquationObject, 'svg' | 'color' | 'width' | 'height'>): string {
  return `${o.color}|${o.width}|${o.height}|${o.svg}`;
}

/** The image for an equation, creating and decoding it on first use. */
export function equationImage(o: Pick<EquationObject, 'svg' | 'color' | 'width' | 'height'>) {
  const k = key(o);
  let entry = cache.get(k);
  if (!entry) {
    const img = new Image();
    const ready = new Promise<HTMLImageElement>((resolve) => {
      img.onload = () => resolve(img);
      img.onerror = () => resolve(img);
    });
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(equationSvgDocument(o))}`;
    entry = { img, ready };
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(k, entry);
  }
  return entry;
}

/** Resolves once every equation image on a page has decoded (for off-screen renders). */
export function preloadEquations(objects: readonly { type: string }[]): Promise<unknown> {
  return Promise.all(
    objects.filter((o): o is EquationObject => o.type === 'equation').map((o) => equationImage(o).ready),
  );
}
