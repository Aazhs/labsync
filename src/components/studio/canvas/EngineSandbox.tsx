'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import {
  BringToFront, Circle, CircleQuestionMark, Code, Copy, Diamond, Network, Workflow, Eraser, Hand, Highlighter, Keyboard, Maximize, Menu, Minus,
  MousePointer2, MoveRight, Pencil, PenLine, Pointer, Redo2, SendToBack, Square, Trash, Triangle, Type, Undo2, X,
} from 'lucide-react';
import type {
  CanvasObject, CodeLanguage, CodeObject, Command, DataStructureKind, FlowNodeKind, ShapeKind, SmoothingPreset, StylePatch,
  ToolId, ToolSettings, Viewport, WhiteboardCanvasHandle,
} from '@/lib/studio/model';
import { CODE_LANGUAGES } from '@/lib/studio/highlight';
import { DS_KINDS } from '@/lib/studio/dataStructures';
import { FLOW_KINDS } from '@/lib/studio/flowchart';
import { createStudioStore, activePage } from '@/lib/studio/store';
import { emptyBoard, fixtureBoard } from '@/lib/studio/fixtures';
import { PRESET_LABELS } from '@/lib/studio/strokes';
import { defaultSettingsFor, isInkTool } from '@/lib/studio/tools';
import './sandbox.css';

/**
 * TEMPORARY engine sandbox for Person A (dev builds only, at /studio-sandbox).
 * It stands in for Person B's workspace shell so the canvas can be tried on its own.
 * Delete it once /studio/[boardId] hosts the canvas.
 */

const WhiteboardCanvas = dynamic(() => import('./WhiteboardCanvas'), { ssr: false });

interface Slot {
  key: string;
  label: string;
  tool: ToolId;
  shapeKind?: ShapeKind;
  icon: ReactNode;
  /** Letter shortcut; slots also get 1–9, 0 by position. */
  letter?: string;
}

const SLOTS: Slot[] = [
  { key: 'select', label: 'Select', tool: 'select', icon: <MousePointer2 size={17} />, letter: 'v' },
  { key: 'pen', label: 'Pen', tool: 'pen', icon: <PenLine size={17} />, letter: 'p' },
  { key: 'pencil', label: 'Pencil', tool: 'pencil', icon: <Pencil size={17} />, letter: 'b' },
  { key: 'highlighter', label: 'Highlighter', tool: 'highlighter', icon: <Highlighter size={17} />, letter: 'h' },
  { key: 'eraser', label: 'Eraser', tool: 'eraser', icon: <Eraser size={17} />, letter: 'e' },
  { key: 'rectangle', label: 'Rectangle', tool: 'shape', shapeKind: 'rectangle', icon: <Square size={17} />, letter: 'r' },
  { key: 'diamond', label: 'Diamond', tool: 'shape', shapeKind: 'diamond', icon: <Diamond size={17} /> },
  { key: 'ellipse', label: 'Ellipse', tool: 'shape', shapeKind: 'ellipse', icon: <Circle size={17} />, letter: 'o' },
  { key: 'arrow', label: 'Arrow', tool: 'arrow', icon: <MoveRight size={17} />, letter: 'a' },
  { key: 'line', label: 'Line', tool: 'shape', shapeKind: 'line', icon: <Minus size={17} />, letter: 'i' },
  { key: 'triangle', label: 'Triangle', tool: 'shape', shapeKind: 'triangle', icon: <Triangle size={17} /> },
  { key: 'text', label: 'Text', tool: 'text', icon: <Type size={17} />, letter: 't' },
  { key: 'code', label: 'Code block', tool: 'code', icon: <Code size={17} />, letter: 'c' },
  { key: 'dataStructure', label: 'Data structures', tool: 'dataStructure', icon: <Network size={17} />, letter: 'd' },
  { key: 'flowchart', label: 'Flowchart', tool: 'flowchart', icon: <Workflow size={17} />, letter: 'f' },
  { key: 'laser', label: 'Laser pointer', tool: 'laser', icon: <Pointer size={17} />, letter: 'l' },
  { key: 'pan', label: 'Hand (or hold Space)', tool: 'pan', icon: <Hand size={17} /> },
];

const INK = ['#17171a', '#d42a3c', '#178a4c', '#2450d6', '#c98a00', '#6a45d1'];
const HIGHLIGHT = ['#ffd84d', '#8ef0a7', '#7cc7ff', '#ff9ccf', '#ffb36b', '#c9b5ff'];
const FILLS: Array<string | null> = [null, '#ffe3e3', '#d3f9d8', '#d0ebff', '#fff3bf', '#e5dbff'];
const WIDTHS = [
  { label: 'Thin', value: 2 },
  { label: 'Medium', value: 4 },
  { label: 'Bold', value: 8 },
];
const FONT_SIZES = [
  { label: 'S', value: 16 },
  { label: 'M', value: 24 },
  { label: 'L', value: 36 },
  { label: 'XL', value: 56 },
];
const PRESETS: SmoothingPreset[] = ['precise', 'balanced', 'smooth'];
const CODE_SIZES = [
  { label: 'S', value: 13 },
  { label: 'M', value: 16 },
  { label: 'L', value: 20 },
  { label: 'XL', value: 26 },
];
const SHORT_LANG: Record<CodeLanguage, string> = { c: 'C', cpp: 'C++', java: 'Java', python: 'Py', javascript: 'JS' };

const SHORTCUTS: Array<[string, string]> = [
  ['Undo / redo', 'Ctrl+Z · Ctrl+Shift+Z (or Ctrl+Y)'],
  ['Tools', '1–9, 0 or V P B H E R O A I T C D F L'],
  ['Connect pieces', 'With the flowchart or data-structure tool, drag from one piece to another'],
  ['New connected step', 'Drag from a piece into empty space'],
  ['Edit text, code or labels', 'Double-click, or select and press Enter'],
  ['Pan', 'Hold Space and drag · middle mouse'],
  ['Zoom', 'Scroll · Ctrl + / Ctrl − · Ctrl+0 for 100%'],
  ['Zoom to fit', 'Shift+1'],
  ['Select all', 'Ctrl+A'],
  ['Copy / cut / paste', 'Ctrl+C · Ctrl+X · Ctrl+V (pasting text makes a text box)'],
  ['Duplicate', 'Ctrl+D'],
  ['Delete', 'Delete or Backspace'],
  ['Move selection', 'Arrow keys (Shift = 10px)'],
  ['Bring to front / send to back', 'Ctrl+Shift+] · Ctrl+Shift+['],
  ['Square, circle, 15° lines', 'Hold Shift while drawing'],
  ['Keep proportions when resizing', 'Hold Shift while dragging a corner'],
  ['New text', 'Double-click empty space'],
  ['Finish editing', 'Esc or Ctrl+Enter, or click away'],
];

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function initialSettings(): Partial<Record<ToolId, ToolSettings>> {
  return Object.fromEntries(SLOTS.map((s) => [s.tool, defaultSettingsFor(s.tool)]));
}

/** The style of the first selected object, in tool-settings terms, for the properties panel. */
function styleOf(o: CanvasObject): Partial<ToolSettings> {
  switch (o.type) {
    case 'stroke':
      return { color: o.color, size: o.size, opacity: o.opacity };
    case 'shape':
      return { color: o.stroke, size: o.strokeWidth, opacity: o.opacity, fill: o.fill };
    case 'text':
      return { color: o.color, fontSize: o.fontSize };
    case 'code':
      return { fontSize: o.fontSize, codeLanguage: o.language, codeTheme: o.theme };
    default:
      return {};
  }
}

export default function EngineSandbox() {
  const store = useMemo(() => {
    const s = createStudioStore();
    s.getState().loadBoard(emptyBoard());
    return s;
  }, []);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const page = activePage(state);

  const canvasRef = useRef<WhiteboardCanvasHandle>(null);
  const [slotKey, setSlotKey] = useState('pen');
  const slot = SLOTS.find((s) => s.key === slotKey)!;
  const [settingsByTool, setSettingsByTool] = useState(initialSettings);
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [selection, setSelection] = useState<CanvasObject[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const tool = slot.tool;
  const settings: ToolSettings = { ...settingsByTool[tool]!, ...(slot.shapeKind && { shapeKind: slot.shapeKind }) };

  const pickSlot = useCallback((key: string) => {
    setSlotKey(key);
    setMenuOpen(false);
  }, []);

  const onToolChange = useCallback((t: ToolId) => {
    const match = SLOTS.find((s) => s.tool === t);
    if (match) setSlotKey(match.key);
  }, []);

  const onCommand = useCallback((cmd: Command) => store.getState().applyCommand(cmd), [store]);

  // Style changes apply to the selection when there is one, otherwise to the current tool.
  const editingSelection = tool === 'select' && selection.length > 0;
  const shown: Partial<ToolSettings> = editingSelection ? styleOf(selection[0]) : settings;
  const change = (
    patch: StylePatch & { smoothing?: SmoothingPreset; eraserMode?: 'object' | 'partial'; dsKind?: DataStructureKind; flowKind?: FlowNodeKind },
  ) => {
    if (editingSelection) {
      canvasRef.current?.applyStyle(patch);
      return;
    }
    setSettingsByTool((all) => ({ ...all, [tool]: { ...all[tool]!, ...patch } }));
  };

  // Undo/redo and tool shortcuts. (Selection, clipboard and zoom keys live in the canvas.)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.getState().redo();
        else store.getState().undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        store.getState().redo();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === '?') {
        setHelpOpen((o) => !o);
        return;
      }
      if (e.shiftKey) return;
      const byDigit = /^[0-9]$/.test(e.key) ? SLOTS[(Number(e.key) + 9) % 10] : undefined;
      const byLetter = SLOTS.find((s) => s.letter === key);
      const next = byDigit ?? byLetter;
      if (next) pickSlot(next.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, pickSlot]);

  if (!page) return null;

  const showColour = editingSelection
    ? selection.some((o) => o.type === 'stroke' || o.type === 'shape' || o.type === 'text')
    : ['pen', 'pencil', 'highlighter', 'shape', 'arrow', 'text'].includes(tool);
  const showFill = editingSelection ? selection.some((o) => o.type === 'shape') : tool === 'shape' && slot.shapeKind !== 'line';
  const showWidth = editingSelection
    ? selection.some((o) => o.type === 'stroke' || o.type === 'shape')
    : ['pen', 'pencil', 'highlighter', 'shape', 'arrow'].includes(tool);
  const showOpacity = editingSelection ? selection.some((o) => o.type !== 'text') : ['pen', 'pencil', 'highlighter', 'shape', 'arrow'].includes(tool);
  const showFont = editingSelection ? selection.some((o) => o.type === 'text') : tool === 'text';
  const showCode = editingSelection ? selection.some((o) => o.type === 'code') : tool === 'code';
  const editingOther = editingSelection && !showColour && !showCode;
  const showPanel = (editingSelection && !editingOther) || showColour || showCode || ['eraser', 'dataStructure', 'flowchart'].includes(tool) || editingOther;
  const palette = tool === 'highlighter' ? HIGHLIGHT : INK;
  const widths = tool === 'highlighter' ? WIDTHS.map((w) => ({ ...w, value: w.value * 5 })) : WIDTHS;

  return (
    <div className="sbx">
      <div className="sbx-canvas">
        <WhiteboardCanvas
          ref={canvasRef}
          page={page}
          activeTool={tool}
          toolSettings={settings}
          onCommand={onCommand}
          onViewportChange={setViewport}
          onSelectionChange={setSelection}
          onToolChange={onToolChange}
        />
      </div>

      {/* Top left: menu */}
      <div className="sbx-corner sbx-tl">
        <button className="sbx-icon" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <Menu size={18} />
        </button>
        {menuOpen && (
          <div className="sbx-menu" role="menu">
            <button role="menuitem" onClick={() => { store.getState().loadBoard(fixtureBoard()); setMenuOpen(false); setTimeout(() => canvasRef.current?.fitToScreen()); }}>
              Load sample board
            </button>
            <button role="menuitem" onClick={() => { canvasRef.current?.fitToScreen(); setMenuOpen(false); }}>
              Zoom to fit content <kbd>Shift+1</kbd>
            </button>
            <button
              role="menuitem"
              onClick={async () => {
                setMenuOpen(false);
                const { renderPagePng } = await import('./renderPage');
                const blob = await renderPagePng(page, { scale: 2 });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'faculty-studio-page.png';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download page as PNG <kbd>test</kbd>
            </button>
            <button role="menuitem" onClick={() => { setHelpOpen(true); setMenuOpen(false); }}>
              Keyboard shortcuts <kbd>?</kbd>
            </button>
            <button
              role="menuitem"
              className="sbx-danger"
              onClick={() => {
                if (!confirmClear) return setConfirmClear(true);
                const objects = page.objects;
                if (objects.length) store.getState().applyCommand({ kind: 'remove', pageId: page.id, objects });
                setConfirmClear(false);
                setMenuOpen(false);
              }}
              onMouseLeave={() => setConfirmClear(false)}
            >
              {confirmClear ? 'Click again to clear the page' : 'Clear page (can be undone)'}
            </button>
            <p className="sbx-note">Engine sandbox · temporary until the Studio workspace is built</p>
          </div>
        )}
      </div>

      {/* Top centre: tools */}
      <div className="sbx-toolbar" role="toolbar" aria-label="Tools">
        {SLOTS.map((s, i) => {
          const digit = i < 10 ? String((i + 1) % 10) : undefined;
          const hint = [digit, s.letter?.toUpperCase()].filter(Boolean).join(' or ');
          return (
            <button
              key={s.key}
              className="sbx-tool"
              aria-pressed={slotKey === s.key}
              aria-label={s.label}
              title={hint ? `${s.label} — ${hint}` : s.label}
              onClick={() => pickSlot(s.key)}
            >
              {s.icon}
              {digit && <span className="sbx-digit">{digit}</span>}
            </button>
          );
        })}
      </div>

      {/* Left: properties */}
      {showPanel && !menuOpen && (
        <aside className="sbx-panel" aria-label="Style">
          {showColour && (
            <Section title={editingSelection ? 'Colour' : tool === 'shape' || tool === 'arrow' ? 'Stroke' : 'Colour'}>
              <div className="sbx-swatches">
                {palette.map((c) => (
                  <button key={c} className="sbx-swatch" style={{ background: c }} aria-label={c} aria-pressed={shown.color === c} onClick={() => change({ color: c })} />
                ))}
                <label className="sbx-swatch sbx-custom" title="Custom colour">
                  <input type="color" value={shown.color ?? '#17171a'} onChange={(e) => change({ color: e.target.value })} aria-label="Custom colour" />
                </label>
              </div>
            </Section>
          )}
          {showFill && (
            <Section title="Background">
              <div className="sbx-swatches">
                {FILLS.map((c) => (
                  <button
                    key={c ?? 'none'}
                    className={`sbx-swatch${c ? '' : ' sbx-none'}`}
                    style={{ background: c ?? undefined }}
                    aria-label={c ?? 'No fill'}
                    aria-pressed={(shown.fill ?? null) === c}
                    onClick={() => change({ fill: c })}
                  />
                ))}
              </div>
            </Section>
          )}
          {showWidth && (
            <Section title="Stroke width">
              <div className="sbx-seg">
                {widths.map((w) => (
                  <button key={w.label} aria-pressed={shown.size === w.value} onClick={() => change({ size: w.value })} title={w.label}>
                    <span className="sbx-line" style={{ height: Math.max(1, Math.min(10, w.value / (tool === 'highlighter' ? 4 : 1))) }} />
                  </button>
                ))}
              </div>
              <input type="range" min={1} max={tool === 'highlighter' ? 60 : 24} value={shown.size ?? 4} onChange={(e) => change({ size: Number(e.target.value) })} aria-label="Stroke width" />
            </Section>
          )}
          {!editingSelection && isInkTool(tool) && tool !== 'highlighter' && (
            <Section title="Handwriting">
              <div className="sbx-seg">
                {PRESETS.map((p) => (
                  <button key={p} aria-pressed={settings.smoothing === p} onClick={() => change({ smoothing: p })}>
                    {PRESET_LABELS[p]}
                  </button>
                ))}
              </div>
            </Section>
          )}
          {showFont && (
            <Section title="Font size">
              <div className="sbx-seg">
                {FONT_SIZES.map((f) => (
                  <button key={f.label} aria-pressed={shown.fontSize === f.value} onClick={() => change({ fontSize: f.value })}>
                    {f.label}
                  </button>
                ))}
              </div>
            </Section>
          )}
          {showCode && (
            <>
              <Section title="Language">
                <div className="sbx-seg">
                  {CODE_LANGUAGES.map((l) => (
                    <button key={l.id} title={l.label} aria-pressed={shown.codeLanguage === l.id} onClick={() => change({ codeLanguage: l.id })}>
                      {SHORT_LANG[l.id]}
                    </button>
                  ))}
                </div>
              </Section>
              <Section title="Theme">
                <div className="sbx-seg">
                  {(['light', 'dark'] as CodeObject['theme'][]).map((t) => (
                    <button key={t} aria-pressed={shown.codeTheme === t} onClick={() => change({ codeTheme: t })}>
                      {t === 'light' ? 'Light' : 'Dark'}
                    </button>
                  ))}
                </div>
              </Section>
              <Section title="Font size">
                <div className="sbx-seg">
                  {CODE_SIZES.map((f) => (
                    <button key={f.label} aria-pressed={shown.fontSize === f.value} onClick={() => change({ fontSize: f.value })}>
                      {f.label}
                    </button>
                  ))}
                </div>
              </Section>
              {!editingSelection && <p className="sbx-note">Click the board to add a block. Double-click a block to edit its code.</p>}
            </>
          )}
          {!editingSelection && tool === 'dataStructure' && (
            <Section title="Piece">
              <div className="sbx-list">
                {DS_KINDS.map((k) => (
                  <button key={k.id} aria-pressed={settings.dsKind === k.id} onClick={() => change({ dsKind: k.id })}>
                    {k.label}
                  </button>
                ))}
              </div>
              <p className="sbx-note">Click to place. Drag from one piece to another to link them, or into empty space for a new linked piece.</p>
            </Section>
          )}
          {!editingSelection && tool === 'flowchart' && (
            <Section title="Step">
              <div className="sbx-list">
                {FLOW_KINDS.map((k) => (
                  <button key={k.id} aria-pressed={settings.flowKind === k.id} onClick={() => change({ flowKind: k.id })}>
                    {k.label}
                  </button>
                ))}
              </div>
              <p className="sbx-note">Click to place. Drag between steps to connect them, or into empty space for the next step. Double-click to edit text.</p>
            </Section>
          )}
          {tool === 'eraser' && (
            <>
              <Section title="Eraser">
                <div className="sbx-seg">
                  <button aria-pressed={settings.eraserMode === 'partial'} onClick={() => change({ eraserMode: 'partial' })}>Rub out</button>
                  <button aria-pressed={settings.eraserMode === 'object'} onClick={() => change({ eraserMode: 'object' })}>Whole object</button>
                </div>
              </Section>
              <Section title="Eraser size">
                <input type="range" min={6} max={120} value={settings.size} onChange={(e) => change({ size: Number(e.target.value) })} aria-label="Eraser size" />
              </Section>
            </>
          )}
          {showOpacity && (
            <Section title="Opacity">
              <input type="range" min={0.1} max={1} step={0.05} value={shown.opacity ?? 1} onChange={(e) => change({ opacity: Number(e.target.value) })} aria-label="Opacity" />
            </Section>
          )}
          {editingSelection && (
            <Section title="Layers & actions">
              <div className="sbx-actions">
                <button onClick={() => canvasRef.current?.sendToBack()} title="Send to back — Ctrl+Shift+["><SendToBack size={16} /></button>
                <button onClick={() => canvasRef.current?.bringToFront()} title="Bring to front — Ctrl+Shift+]"><BringToFront size={16} /></button>
                <button onClick={() => canvasRef.current?.duplicateSelection()} title="Duplicate — Ctrl+D"><Copy size={16} /></button>
                <button className="sbx-danger" onClick={() => canvasRef.current?.deleteSelection()} title="Delete — Delete"><Trash size={16} /></button>
              </div>
              <p className="sbx-note">{selection.length} selected</p>
            </Section>
          )}
        </aside>
      )}

      {/* Bottom left: zoom and history */}
      <div className="sbx-corner sbx-bl">
        <div className="sbx-group">
          <button onClick={() => canvasRef.current?.zoomBy(1 / 1.2)} aria-label="Zoom out" title="Zoom out — Ctrl −"><Minus size={15} /></button>
          <button className="sbx-zoom" onClick={() => canvasRef.current?.resetZoom()} title="Reset to 100% — Ctrl+0">
            {Math.round(viewport.scale * 100)}%
          </button>
          <button onClick={() => canvasRef.current?.zoomBy(1.2)} aria-label="Zoom in" title="Zoom in — Ctrl +">+</button>
        </div>
        <button className="sbx-icon" onClick={() => canvasRef.current?.fitToScreen()} aria-label="Zoom to fit" title="Zoom to fit — Shift+1"><Maximize size={15} /></button>
        <div className="sbx-group">
          <button onClick={() => store.getState().undo()} disabled={!state.canUndo} aria-label="Undo" title="Undo — Ctrl+Z"><Undo2 size={16} /></button>
          <button onClick={() => store.getState().redo()} disabled={!state.canRedo} aria-label="Redo" title="Redo — Ctrl+Shift+Z"><Redo2 size={16} /></button>
        </div>
      </div>

      {/* Bottom right: help */}
      <div className="sbx-corner sbx-br">
        <button className="sbx-icon" onClick={() => setHelpOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts — ?"><CircleQuestionMark size={17} /></button>
      </div>

      {helpOpen && (
        <div className="sbx-dialog-backdrop" onClick={() => setHelpOpen(false)}>
          <div className="sbx-dialog" role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
            <header>
              <Keyboard size={18} />
              <h2>Keyboard shortcuts</h2>
              <button className="sbx-icon" onClick={() => setHelpOpen(false)} aria-label="Close"><X size={16} /></button>
            </header>
            <dl>
              {SHORTCUTS.map(([what, keys]) => (
                <div key={what}>
                  <dt>{what}</dt>
                  <dd>{keys}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sbx-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
