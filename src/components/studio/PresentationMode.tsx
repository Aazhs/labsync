'use client';

// Presentation mode (B7.1): full screen, only the page plus a small page indicator
// and controls. Starts read-only; the laser pointer and one pen stay available.
// Arrow keys / PageUp / PageDown / Space change pages, Esc exits.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { ChevronLeft, ChevronRight, Eye, PenLine, Wand2, X } from 'lucide-react';
import { PAGE_HEIGHT, PAGE_WIDTH, type Command, type Page, type ToolId, type ToolSettings, type Viewport, type WhiteboardCanvasProps } from '@/lib/studio/model';
import { isTypingTarget } from '@/lib/studio/shortcuts';
import Background from './canvas/Background';

type PresentTool = 'pan' | 'laser' | 'pen';

function fit(w: number, h: number): Viewport {
  const scale = Math.min(w / PAGE_WIDTH, h / PAGE_HEIGHT);
  return { scale, x: (w - PAGE_WIDTH * scale) / 2, y: (h - PAGE_HEIGHT * scale) / 2 };
}

export default function PresentationMode({
  pages,
  startPageId,
  Canvas,
  settings,
  onCommand,
  onPageChange,
  onExit,
}: {
  pages: Page[];
  startPageId: string;
  Canvas: ComponentType<WhiteboardCanvasProps>;
  settings: Record<ToolId, ToolSettings>;
  onCommand: (cmd: Command) => void;
  onPageChange: (pageId: string) => void;
  onExit: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, pages.findIndex((p) => p.id === startPageId)));
  const [tool, setTool] = useState<PresentTool>('pan');
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [hud, setHud] = useState(true);
  const exitRef = useRef(onExit);
  useEffect(() => {
    exitRef.current = onExit;
  });

  const page = pages[Math.min(index, pages.length - 1)];

  const refit = useCallback(() => {
    const el = rootRef.current;
    if (el) setViewport(fit(el.clientWidth, el.clientHeight));
  }, []);
  useLayoutEffect(refit, [refit, index]);
  useEffect(() => {
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [refit]);

  const go = useCallback(
    (delta: number) => {
      const next = Math.min(pages.length - 1, Math.max(0, index + delta));
      if (next === index) return;
      setIndex(next);
      onPageChange(pages[next].id);
    },
    [pages, index, onPageChange]
  );

  // Full screen on enter; leaving full screen (e.g. browser Esc) ends the presentation.
  useEffect(() => {
    const el = rootRef.current;
    let entered = false;
    el?.requestFullscreen?.().then(() => (entered = true), () => {});
    const onChange = () => {
      if (entered && !document.fullscreenElement) exitRef.current();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const k = e.key;
      if (k === 'Escape') onExit();
      else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(k)) go(1);
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) go(-1);
      else if (k === 'Home') go(-pages.length);
      else if (k === 'End') go(pages.length);
      else if (k.toLowerCase() === 'l') setTool((t) => (t === 'laser' ? 'pan' : 'laser'));
      else if (k.toLowerCase() === 'p') setTool((t) => (t === 'pen' ? 'pan' : 'pen'));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [go, onExit, pages.length]);

  // Fade the controls when the mouse rests.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setHud(true);
      clearTimeout(t);
      t = setTimeout(() => setHud(false), 2200);
    };
    wake();
    window.addEventListener('pointermove', wake);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', wake);
    };
  }, []);

  if (!page) return null;
  const toolSettings = tool === 'laser' ? settings.laser : settings.pen;

  return (
    <div ref={rootRef} className={`st-present studio${hud ? ' hud-visible' : ''}`} role="dialog" aria-label="Presentation" aria-modal="true">
      <Background kind={page.background} viewport={viewport} />
      <div className="st-canvas-host">
        <Canvas
          page={page}
          activeTool={tool}
          toolSettings={toolSettings}
          viewport={viewport}
          readOnly
          allowedTools={['laser', 'pen']}
          onCommand={onCommand}
          onViewportChange={() => {}}
        />
      </div>
      <div className="st-present-hud" role="toolbar" aria-label="Presentation controls">
        <button className="btn-icon" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous page" data-tip="Previous (←)" data-tip-side="top">
          <ChevronLeft size={18} />
        </button>
        <span className="st-present-count" aria-live="polite">{index + 1} / {pages.length}</span>
        <button className="btn-icon" onClick={() => go(1)} disabled={index >= pages.length - 1} aria-label="Next page" data-tip="Next (→)" data-tip-side="top">
          <ChevronRight size={18} />
        </button>
        <span className="st-top-sep" />
        <button className={`btn-icon${tool === 'pan' ? ' active' : ''}`} aria-pressed={tool === 'pan'} onClick={() => setTool('pan')} aria-label="View only" data-tip="View only" data-tip-side="top">
          <Eye size={17} />
        </button>
        <button className={`btn-icon${tool === 'laser' ? ' active' : ''}`} aria-pressed={tool === 'laser'} onClick={() => setTool((t) => (t === 'laser' ? 'pan' : 'laser'))} aria-label="Laser pointer" data-tip="Laser pointer (L)" data-tip-side="top">
          <Wand2 size={17} />
        </button>
        <button className={`btn-icon${tool === 'pen' ? ' active' : ''}`} aria-pressed={tool === 'pen'} onClick={() => setTool((t) => (t === 'pen' ? 'pan' : 'pen'))} aria-label="Pen" data-tip="Pen (P)" data-tip-side="top">
          <PenLine size={17} />
        </button>
        <span className="st-top-sep" />
        <button className="btn-icon" onClick={onExit} aria-label="Exit presentation" data-tip="Exit (Esc)" data-tip-side="top">
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
