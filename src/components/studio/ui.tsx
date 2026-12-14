'use client';

// Small shared pieces for the Studio interface: dialogs, icons, the teacher gate.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  Circle, Code, Eraser, Hand, Highlighter, MousePointer2, MoveUpRight, Network, Pencil, PenLine, Shapes, Sigma, Type, Wand2,
  Workflow, type LucideIcon,
} from 'lucide-react';
import { restoreTeacherSession, type TeacherUser } from '@/lib/teacherAuth';

/** lucide icons the tool registry may name. Unknown names fall back to a circle. */
const TOOL_ICONS: Record<string, LucideIcon> = {
  MousePointer2, Hand, PenLine, Pencil, Highlighter, Eraser, Shapes, Type, Wand2, Sigma, MoveUpRight, Code, Network, Workflow,
};
export const toolIcon = (name: string): LucideIcon => TOOL_ICONS[name] ?? Circle;

/** Confirms the teacher session; anyone else is sent to /login and back here after. */
export function useTeacherGate(nextPath: string): TeacherUser | null {
  const router = useRouter();
  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  useEffect(() => {
    let cancelled = false;
    restoreTeacherSession()
      .then((t) => {
        if (cancelled) return;
        if (!t) router.replace(`/login?next=${encodeURIComponent(nextPath)}`);
        else setTeacher(t);
      })
      .catch(() => !cancelled && router.replace(`/login?next=${encodeURIComponent(nextPath)}`));
    return () => {
      cancelled = true;
    };
  }, [router, nextPath]);
  return teacher;
}

export function Dialog({
  title,
  onClose,
  children,
  wide,
  labelledBy = 'st-dialog-title',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const el = ref.current;
    // Focus after the opening pointer/mouse event has finished, or its default
    // action (focusing the page) would take the focus straight back.
    const focusTimer = setTimeout(() => {
      if (el && !el.contains(document.activeElement)) {
        el.querySelector<HTMLElement>('textarea, input:not([type="hidden"]):not([hidden]), button.btn-primary, button')?.focus();
      }
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')]
          .filter((n) => !n.hasAttribute('disabled'));
        if (!items.length) return;
        const firstItem = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstItem) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          firstItem.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="st-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`st-dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} data-no-shortcuts>
        <h2 id={labelledBy}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p>{message}</p>
      <div className="st-dialog-actions">
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy} autoFocus>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** Dialog with one validated text field (new board, rename). */
export function PromptDialog({
  title,
  label,
  initial,
  confirmLabel,
  maxLength = 80,
  onSubmit,
  onCancel,
}: {
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  maxLength?: number;
  onSubmit: (value: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = value.trim();
    if (!clean) return setError('Please enter a name.');
    if (clean.length > maxLength) return setError(`Keep it under ${maxLength} characters.`);
    setBusy(true);
    try {
      await onSubmit(clean);
    } catch (err) {
      setError((err as Error).message || 'Something went wrong.');
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={onCancel}>
      <form onSubmit={submit} noValidate>
        <label className="st-label" htmlFor="st-prompt">{label}</label>
        <input
          id="st-prompt"
          className="st-input"
          value={value}
          maxLength={maxLength + 20}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'st-prompt-error' : undefined}
        />
        {error && <div id="st-prompt-error" className="st-field-error" role="alert">{error}</div>}
        <div className="st-dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : confirmLabel}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const s = Math.round((Date.now() - then) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
