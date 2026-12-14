// Mock of Person A's off-screen renderPage(page, { scale, background }) (S3).
// Draws a page into a canvas with no interface elements, for export and thumbnails.

import { backgroundSvg } from '../backgrounds';
import { PAGE_HEIGHT, PAGE_WIDTH, type Page, type RenderPage, type RenderPageOptions } from '../model';
import { objectsSvg } from './pageSvg';

/** The complete page as a standalone SVG document. */
export function pageToSvgDocument(page: Page, options: Partial<RenderPageOptions> = {}): string {
  const scale = options.scale ?? 1;
  const bg = options.background ?? page.background;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH * scale}" height="${PAGE_HEIGHT * scale}" ` +
    `viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">` +
    backgroundSvg(bg, PAGE_WIDTH, PAGE_HEIGHT) +
    objectsSvg(page) +
    `</svg>`
  );
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not draw this page.'));
    img.src = url;
  });
}

export const mockRenderPage: RenderPage = async (page, options) => {
  const scale = Math.max(0.05, options.scale);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_WIDTH * scale);
  canvas.height = Math.round(PAGE_HEIGHT * scale);
  const url = URL.createObjectURL(
    new Blob([pageToSvgDocument(page, { ...options, scale })], { type: 'image/svg+xml;charset=utf-8' })
  );
  try {
    const img = await loadImage(url);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
};
