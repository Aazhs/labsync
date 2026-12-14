'use client';

// Export dialog (B7.2): PNG of the current page, PDF of every page, JSON backup,
// and JSON import (validated; imports as a new board).

import { useRef, useState } from 'react';
import { FileImage, FileJson, FileText, FileUp } from 'lucide-react';
import {
  downloadBlob,
  exportBoardJson,
  exportBoardPdf,
  exportPagePng,
  fileName,
  readBoardFile,
  type PngScale,
} from '@/lib/studio/ExportManager';
import type { Board, BoardFile, Page, RenderPage } from '@/lib/studio/model';
import { Dialog } from './ui';

export default function ExportDialog({
  board,
  pages,
  activePage,
  renderPage,
  onImport,
  onClose,
}: {
  board: Board;
  pages: Page[];
  activePage: Page;
  renderPage: RenderPage;
  onImport: (file: BoardFile) => Promise<void>;
  onClose: () => void;
}) {
  const [scale, setScale] = useState<PngScale>(2);
  const [busy, setBusy] = useState<null | 'png' | 'pdf' | 'json' | 'import'>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<string | void>) => {
    setBusy(kind);
    setMessage(null);
    try {
      const done = await fn();
      if (done) setMessage({ kind: 'ok', text: done });
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message || 'Export failed.' });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  return (
    <Dialog title="Export and import" onClose={onClose} wide>
      <section className="st-section">
        <h3><FileImage size={14} style={{ verticalAlign: -2 }} /> Image of this page</h3>
        <p>“{activePage.title}” as a PNG, without any toolbars.</p>
        <div className="st-row">
          <div className="st-seg" role="group" aria-label="Image size">
            {([1, 2, 3] as PngScale[]).map((s) => (
              <button key={s} aria-pressed={scale === s} onClick={() => setScale(s)} data-tip={`${1920 * s} × ${1080 * s} px`} data-tip-side="top">
                {s}x
              </button>
            ))}
          </div>
          <button
            className="btn btn-primary"
            disabled={busy !== null}
            onClick={() => run('png', async () => {
              const blob = await exportPagePng(activePage, scale, renderPage);
              downloadBlob(blob, fileName(`${board.title} - ${activePage.title}`, 'png'));
              return 'PNG downloaded.';
            })}
          >
            {busy === 'png' ? 'Exporting…' : 'Download PNG'}
          </button>
        </div>
      </section>

      <section className="st-section">
        <h3><FileText size={14} style={{ verticalAlign: -2 }} /> PDF of the whole board</h3>
        <p>One PDF page per board page ({pages.length} {pages.length === 1 ? 'page' : 'pages'}), ready to share or print.</p>
        <button
          className="btn btn-primary"
          disabled={busy !== null}
          onClick={() => run('pdf', async () => {
            const blob = await exportBoardPdf(board, pages, renderPage, (d, t) => setProgress(`Page ${d} of ${t}…`));
            downloadBlob(blob, fileName(board.title, 'pdf'));
            return 'PDF downloaded.';
          })}
        >
          {busy === 'pdf' ? progress ?? 'Preparing…' : 'Download PDF'}
        </button>
      </section>

      <section className="st-section">
        <h3><FileJson size={14} style={{ verticalAlign: -2 }} /> Backup</h3>
        <p>The full board as a JSON file. Import it later to get the same board back.</p>
        <div className="st-row">
          <button
            className="btn btn-secondary"
            disabled={busy !== null}
            onClick={() => run('json', async () => {
              downloadBlob(exportBoardJson(board, pages), fileName(board.title, 'json'));
              return 'Backup downloaded.';
            })}
          >
            Download backup (.json)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void run('import', async () => {
                const result = await readBoardFile(file);
                if (!result.ok) throw new Error(`Could not import “${file.name}”: ${result.error}`);
                await onImport(result.file);
              });
            }}
          />
          <button className="btn btn-ghost" disabled={busy !== null} onClick={() => fileRef.current?.click()} data-tip="Opens the backup as a new board">
            <FileUp size={14} /> {busy === 'import' ? 'Importing…' : 'Import a backup'}
          </button>
        </div>
      </section>

      {message && (
        <div className={message.kind === 'error' ? 'st-error' : 'st-notice'} role={message.kind === 'error' ? 'alert' : 'status'} style={{ margin: '6px 0 0' }}>
          {message.text}
        </div>
      )}
      <div className="st-dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}
