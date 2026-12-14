// Export and import (B7.2): PNG of a page, PDF of the board, JSON backup and import.
// Pages are drawn with renderPage (no interface elements). Work is split per page
// with a yield in between, so the editor stays responsive while exporting.

import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  SCHEMA_VERSION,
  validateBoard,
  type Board,
  type BoardFile,
  type Page,
  type RenderPage,
  type ValidationResult,
} from './model';

export type PngScale = 1 | 2 | 3;

export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/** A safe, readable file name from a board or page title. */
export function fileName(title: string, ext: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'faculty-studio'}.${ext}`;
}

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image.'))), type)
  );
}

export async function exportPagePng(page: Page, scale: PngScale, renderPage: RenderPage): Promise<Blob> {
  const canvas = await renderPage(page, { scale });
  return canvasToBlob(canvas);
}

/**
 * One PDF page per board page, 16:9 landscape. Pages are drawn at 2x so text,
 * code and equations stay sharp when printed or projected.
 */
export async function exportBoardPdf(
  board: Board,
  pages: Page[],
  renderPage: RenderPage,
  onProgress?: (done: number, total: number) => void
): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const w = PAGE_WIDTH / 2, h = PAGE_HEIGHT / 2; // points
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [w, h], compress: true });
  pdf.setProperties({ title: board.title, creator: 'LabSync Faculty Studio' });
  for (let i = 0; i < pages.length; i++) {
    if (i > 0) pdf.addPage([w, h], 'landscape');
    const canvas = await renderPage(pages[i], { scale: 2 });
    pdf.addImage(canvas, 'PNG', 0, 0, w, h, undefined, 'FAST');
    onProgress?.(i + 1, pages.length);
    await nextFrame();
  }
  return pdf.output('blob');
}

export function boardToFile(board: Board, pages: Page[]): BoardFile {
  const ordered = board.pageIds.map((id) => pages.find((p) => p.id === id)).filter(Boolean) as Page[];
  return {
    schemaVersion: SCHEMA_VERSION,
    app: 'labsync-faculty-studio',
    exportedAt: new Date().toISOString(),
    board,
    pages: ordered,
  };
}

export function exportBoardJson(board: Board, pages: Page[]): Blob {
  return new Blob([JSON.stringify(boardToFile(board, pages), null, 1)], { type: 'application/json' });
}

/** Parses and checks a board file. Never throws; bad files get a clear message. */
export function parseBoardFile(text: string): ValidationResult {
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'This file is too large to import (over 50 MB).' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON. Choose a board backup exported from Faculty Studio.' };
  }
  return validateBoard(data);
}

export async function readBoardFile(file: File): Promise<ValidationResult> {
  if (file.size > MAX_IMPORT_BYTES) return { ok: false, error: 'This file is too large to import (over 50 MB).' };
  return parseBoardFile(await file.text());
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
