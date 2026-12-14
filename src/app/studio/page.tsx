'use client';

// Faculty Studio board list (B3.1): the teacher's boards with create, rename,
// duplicate, delete (confirmed) and JSON import.

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Copy, FileUp, LayoutDashboard, Pencil, Plus, Presentation, Trash2 } from 'lucide-react';
import { BoardManager, DEFAULT_BOARD_TITLE, type BoardSummary } from '@/lib/studio/BoardManager';
import { readBoardFile } from '@/lib/studio/ExportManager';
import { isSupabaseConfigured } from '@/lib/supabase';
import { ConfirmDialog, PromptDialog, relativeTime, useTeacherGate } from '@/components/studio/ui';

type Pending =
  | { kind: 'new' }
  | { kind: 'rename'; board: BoardSummary }
  | { kind: 'delete'; board: BoardSummary }
  | null;

function initials(title: string): string {
  return (
    title
      .split(/\s+/)
      .filter((w) => /^[A-Za-z0-9]/.test(w))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'FS'
  );
}

export default function StudioBoardsPage() {
  const router = useRouter();
  const teacher = useTeacherGate('/studio');
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const manager = teacher ? new BoardManager(teacher.id) : null;

  const load = useCallback(async (ownerId: string) => {
    try {
      setBoards(await new BoardManager(ownerId).list());
      setError(null);
    } catch (err) {
      setBoards((b) => b ?? []);
      setError((err as Error).message || 'Could not load your boards.');
    }
  }, []);

  useEffect(() => {
    if (!teacher) return;
    let cancelled = false;
    new BoardManager(teacher.id).list().then(
      (list) => !cancelled && setBoards(list),
      (err: Error) => {
        if (cancelled) return;
        setBoards([]);
        setError(err.message || 'Could not load your boards.');
      }
    );
    return () => {
      cancelled = true;
    };
  }, [teacher]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setError(null);
    } catch (err) {
      setError((err as Error).message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const onImport = async (file: File | undefined) => {
    if (!file || !manager || !teacher) return;
    const result = await readBoardFile(file);
    if (!result.ok) {
      setError(`Could not import “${file.name}”: ${result.error}`);
      return;
    }
    await run(async () => {
      const board = await manager.importBoard(result.file);
      router.push(`/studio/${board.id}`);
    });
  };

  if (!teacher) {
    return (
      <div className="st-loading" role="status" style={{ position: 'fixed' }}>
        <div className="st-spinner" />
      </div>
    );
  }

  return (
    <>
      <header className="st-list-top">
        <Link href="/dashboard" className="btn btn-ghost" data-tip="Back to your labs" aria-label="Back to the dashboard">
          <ArrowLeft size={15} />
          <LayoutDashboard size={15} />
        </Link>
        <div className="st-brand">
          <span className="st-brand-mark"><Presentation size={15} /></span>
          Faculty Studio
        </div>
        <div className="st-spacer" />
        <span className="st-card-meta">{teacher.name}</span>
      </header>

      <main className="st-list-main">
        <div className="st-list-head">
          <div>
            <h1>Your boards</h1>
            <p>Teaching boards for handwriting, code, diagrams and equations. Each board saves as you work.</p>
          </div>
          <div className="st-row">
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                void onImport(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button className="btn btn-secondary" onClick={() => fileRef.current?.click()} disabled={busy} data-tip="Open a board backup (.json)">
              <FileUp size={14} /> Import
            </button>
            <button className="btn btn-primary" onClick={() => setPending({ kind: 'new' })} disabled={busy} data-tip="Create a new board">
              <Plus size={14} /> New board
            </button>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="st-notice">Demo mode: boards are saved in this browser only.</div>
        )}
        {error && (
          <div className="st-error" role="alert">
            <span style={{ flex: 1 }}>{error}</span>
            <button className="btn btn-ghost" onClick={() => setError(null)}>Dismiss</button>
          </div>
        )}

        {boards === null ? (
          <div className="st-grid" aria-busy="true" aria-label="Loading boards">
            {[0, 1, 2].map((i) => <div key={i} className="st-skeleton" />)}
          </div>
        ) : boards.length === 0 ? (
          <div className="st-empty">
            <Presentation size={34} />
            <h2>No boards yet</h2>
            <p>Create a board for your next lecture. You can add pages, code, diagrams and equations.</p>
            <button className="btn btn-primary" onClick={() => setPending({ kind: 'new' })}>
              <Plus size={14} /> Create your first board
            </button>
          </div>
        ) : (
          <div className="st-grid">
            {boards.map((b) => (
              <article key={b.id} className="st-card">
                <Link href={`/studio/${b.id}`} className="st-card-open" aria-label={`Open ${b.title}`}>
                  <div className="st-card-art" aria-hidden="true">{initials(b.title)}</div>
                  <div className="st-card-body">
                    <h2 className="st-card-title">{b.title}</h2>
                    <div className="st-card-meta">
                      {b.pageCount} {b.pageCount === 1 ? 'page' : 'pages'} · edited {relativeTime(b.updatedAt)}
                    </div>
                  </div>
                </Link>
                <div className="st-card-actions">
                  <button className="btn-icon" aria-label={`Rename ${b.title}`} data-tip="Rename" disabled={busy}
                    onClick={() => setPending({ kind: 'rename', board: b })}>
                    <Pencil size={14} />
                  </button>
                  <button className="btn-icon" aria-label={`Duplicate ${b.title}`} data-tip="Duplicate" disabled={busy}
                    onClick={() => run(async () => {
                      await manager!.duplicate(b.id);
                      await load(teacher.id);
                    })}>
                    <Copy size={14} />
                  </button>
                  <button className="btn-icon" aria-label={`Delete ${b.title}`} data-tip="Delete" disabled={busy}
                    onClick={() => setPending({ kind: 'delete', board: b })}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {pending?.kind === 'new' && (
        <PromptDialog
          title="New board"
          label="Board name"
          initial={DEFAULT_BOARD_TITLE}
          confirmLabel="Create board"
          onCancel={() => setPending(null)}
          onSubmit={async (title) => {
            const board = await manager!.create(title);
            router.push(`/studio/${board.id}`);
          }}
        />
      )}
      {pending?.kind === 'rename' && (
        <PromptDialog
          title="Rename board"
          label="Board name"
          initial={pending.board.title}
          confirmLabel="Rename"
          onCancel={() => setPending(null)}
          onSubmit={async (title) => {
            const opened = await manager!.open(pending.board.id);
            if (!opened) throw new Error('That board no longer exists.');
            await manager!.rename(opened.board, title);
            setPending(null);
            await load(teacher.id);
          }}
        />
      )}
      {pending?.kind === 'delete' && (
        <ConfirmDialog
          title="Delete this board?"
          message={<>“{pending.board.title}” and all of its {pending.board.pageCount} {pending.board.pageCount === 1 ? 'page' : 'pages'} will be deleted. This cannot be undone.</>}
          confirmLabel="Delete board"
          danger
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={() => run(async () => {
            await manager!.remove(pending.board.id);
            setPending(null);
            await load(teacher.id);
          })}
        />
      )}
    </>
  );
}
