'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Download, Expand, HelpCircle, Maximize, Minimize, Minus, Plus, Presentation, Redo2, Undo2,
} from 'lucide-react';
import type { SaveState } from '@/lib/studio/PersistenceManager';
import { modKey } from '@/lib/studio/shortcuts';

const SAVE_LABEL: Record<SaveState['status'], string> = {
  saved: 'Saved',
  saving: 'Saving…',
  offline: 'Offline',
  conflict: 'Conflict',
  error: 'Not saved',
};

function saveTip(s: SaveState): string {
  switch (s.status) {
    case 'saved': return s.lastSavedAt ? `All changes saved at ${new Date(s.lastSavedAt).toLocaleTimeString()}` : 'All changes saved';
    case 'saving': return s.pending ? `Saving ${s.pending} ${s.pending === 1 ? 'page' : 'pages'}` : 'Saving';
    case 'offline': return 'Offline: changes are kept on this device and sync when you reconnect';
    case 'conflict': return 'This page changed in another tab or device. Click to choose which version to keep.';
    case 'error': return s.message || 'Could not save. Retrying.';
  }
}

export interface TopBarProps {
  title: string;
  onRename: (title: string) => void;
  save: SaveState;
  onSaveClick: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  onExport: () => void;
  onPresent: () => void;
  onHelp: () => void;
}

export default function TopBar(p: TopBarProps) {
  const [draft, setDraft] = useState(p.title);
  const [shownTitle, setShownTitle] = useState(p.title);
  const [fullscreen, setFullscreen] = useState(false);
  // Follow title changes from outside (e.g. a save) without an effect.
  if (p.title !== shownTitle) {
    setShownTitle(p.title);
    setDraft(p.title);
  }
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const commit = () => {
    const clean = draft.trim();
    if (!clean) setDraft(p.title);
    else if (clean !== p.title) p.onRename(clean);
  };
  const m = modKey();
  const toggleFullscreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});

  return (
    <header className="st-top">
      <Link href="/studio" className="btn-icon" aria-label="All boards" data-tip="All boards">
        <ArrowLeft size={16} />
      </Link>
      <div className="st-brand">
        <span className="st-brand-mark"><Presentation size={14} /></span>
        <span>Faculty Studio</span>
      </div>
      <div className="st-top-sep" />
      <input
        className="st-title-input"
        aria-label="Board title"
        value={draft}
        maxLength={80}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(p.title);
            requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
          }
        }}
      />
      <button
        className="st-save"
        data-status={p.save.status}
        onClick={p.onSaveClick}
        aria-label={`Save status: ${SAVE_LABEL[p.save.status]}. ${saveTip(p.save)}`}
        data-tip={saveTip(p.save)}
        aria-live="polite"
      >
        <span className="dot" />
        {SAVE_LABEL[p.save.status]}
      </button>

      <div className="st-spacer" />

      <div className="st-top-group">
        <button className="btn-icon" onClick={p.onUndo} disabled={!p.canUndo} aria-label="Undo" data-tip={`Undo (${m}+Z)`}>
          <Undo2 size={16} />
        </button>
        <button className="btn-icon" onClick={p.onRedo} disabled={!p.canRedo} aria-label="Redo" data-tip={`Redo (${m}+Shift+Z)`}>
          <Redo2 size={16} />
        </button>
      </div>
      <div className="st-top-sep" />
      <div className="st-top-group">
        <button className="btn-icon" onClick={p.onZoomOut} aria-label="Zoom out" data-tip={`Zoom out (${m}+-)`}>
          <Minus size={15} />
        </button>
        <button className="st-zoom" onClick={p.onZoomFit} aria-label={`Zoom ${Math.round(p.zoom * 100)} percent. Fit page to screen`} data-tip="Fit page to screen">
          {Math.round(p.zoom * 100)}%
        </button>
        <button className="btn-icon" onClick={p.onZoomIn} aria-label="Zoom in" data-tip={`Zoom in (${m}+=)`}>
          <Plus size={15} />
        </button>
      </div>
      <div className="st-top-sep" />
      <div className="st-top-group">
        <button className="btn-icon" onClick={p.onHelp} aria-label="Keyboard shortcuts" data-tip="Keyboard shortcuts (?)">
          <HelpCircle size={16} />
        </button>
        <button className="btn-icon st-hide-narrow" onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} data-tip={fullscreen ? 'Exit full screen' : 'Full screen'}>
          {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
        <button className="btn btn-secondary" onClick={p.onExport} data-tip="Export PNG, PDF or JSON">
          <Download size={14} /> <span className="st-hide-narrow">Export</span>
        </button>
        <button className="btn btn-primary" onClick={p.onPresent} data-tip="Present (F5)">
          <Expand size={14} /> <span className="st-hide-narrow">Present</span>
        </button>
      </div>
    </header>
  );
}
