'use client';

// Equation editor (B5.1): a LaTeX box with live MathJax preview. MathJax loads the
// first time this opens. The result is placed as an equation object that keeps its
// LaTeX, so double-clicking it on the board opens it here again.

import { useEffect, useRef, useState } from 'react';
import { EQUATION_SNIPPETS, LatexError, loadMathJax, renderLatex, type RenderedEquation } from '@/lib/studio/math';
import type { EquationObject } from '@/lib/studio/model';
import { Dialog } from '../ui';

export default function EquationEditor({
  existing,
  onInsert,
  onClose,
}: {
  existing?: EquationObject;
  onInsert: (latex: string, rendered: RenderedEquation) => void;
  onClose: () => void;
}) {
  const [latex, setLatex] = useState(existing?.latex ?? '');
  const [rendered, setRendered] = useState<RenderedEquation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    loadMathJax().then(
      () => setStatus('ready'),
      (err: Error) => {
        setStatus('failed');
        setError(err.message);
      }
    );
  }, []);

  // Live preview, lightly debounced.
  useEffect(() => {
    if (status !== 'ready' || !latex.trim()) return;
    let cancelled = false;
    const t = setTimeout(() => {
      renderLatex(latex)
        .then((r) => {
          if (cancelled) return;
          setRendered(r);
          setError(null);
        })
        .catch((err: Error) => {
          if (cancelled) return;
          setRendered(null);
          setError(err instanceof LatexError ? err.message : 'Could not draw this equation.');
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [latex, status]);

  const insertSnippet = (snippet: string) => {
    const el = areaRef.current;
    if (!el) return setLatex((l) => l + snippet);
    const { selectionStart: a, selectionEnd: b } = el;
    const next = latex.slice(0, a) + snippet + latex.slice(b);
    setLatex(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + snippet.length, a + snippet.length);
    });
  };

  // An empty box shows nothing, whatever the last render was.
  const empty = !latex.trim();
  const shown = empty ? null : rendered;
  const shownError = empty && status === 'ready' ? null : error;
  const canInsert = Boolean(shown && !shownError);

  return (
    <Dialog title={existing ? 'Edit equation' : 'Insert equation'} onClose={onClose} wide>
      <div className="st-eq">
        <label className="st-label" htmlFor="st-latex">LaTeX</label>
        <textarea
          id="st-latex"
          ref={areaRef}
          value={latex}
          autoFocus
          spellCheck={false}
          placeholder="e.g. \frac{-b \pm \sqrt{b^2-4ac}}{2a}"
          onChange={(e) => setLatex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canInsert) onInsert(latex.trim(), shown!);
          }}
          aria-describedby="st-eq-status"
        />
        <div className="st-chip-row" style={{ marginTop: 8 }} role="group" aria-label="Insert a common form">
          {EQUATION_SNIPPETS.map((s) => (
            <button key={s.label} type="button" className="st-chip" onClick={() => insertSnippet(s.latex)} data-tip={s.latex} data-tip-side="top">
              {s.label}
            </button>
          ))}
        </div>
        <div className="st-eq-preview" aria-live="polite" aria-label="Preview">
          {status === 'loading' ? (
            <span className="placeholder">Loading the equation renderer…</span>
          ) : shown ? (
            <div dangerouslySetInnerHTML={{ __html: shown.svg }} />
          ) : (
            <span className="placeholder">{empty ? 'The preview appears here as you type.' : ' '}</span>
          )}
        </div>
        <div id="st-eq-status" className={shownError ? 'st-field-error' : ''} role={shownError ? 'alert' : undefined} style={{ minHeight: 18, marginTop: 6, fontSize: 12 }}>
          {shownError ?? (canInsert ? 'Ctrl+Enter to insert.' : '')}
        </div>
      </div>
      <div className="st-dialog-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!canInsert} onClick={() => onInsert(latex.trim(), shown!)}>
          {existing ? 'Update equation' : 'Insert equation'}
        </button>
      </div>
    </Dialog>
  );
}
