'use client';

// Settings panel (B4.1). Shows only what the active tool supports (from the tool
// registry). Settings are remembered per tool by the workspace. With the select tool and
// something selected, it edits the selection instead (colour, size, layers, duplicate).
// The page background picker is always available here too.

import { ArrowDownToLine, ArrowUpToLine, Copy, Trash2 } from 'lucide-react';
import {
  BACKGROUNDS,
  SHAPE_KINDS,
  SMOOTHING_PRESETS,
  type BackgroundKind,
  type CanvasObject,
  type ShapeKind,
  type StylePatch,
  type ToolDefinition,
  type ToolSettingKey,
  type ToolSettings as Settings,
} from '@/lib/studio/model';
import { BACKGROUND_SPECS, backgroundCss } from '@/lib/studio/backgrounds';
import { CODE_LANGUAGES } from '@/lib/studio/highlight';
import { DS_KINDS } from '@/lib/studio/dataStructures';
import { FLOW_KINDS } from '@/lib/studio/flowchart';
import { PALETTE } from '@/lib/studio/shortcuts';

const PRESET_HELP: Record<Settings['smoothing'], string> = {
  precise: 'Precise: follows your hand closely',
  balanced: 'Balanced: light smoothing',
  smooth: 'Smooth: strong smoothing for neat lines',
};

const SHAPE_LABEL: Record<ShapeKind, string> = {
  rectangle: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', triangle: 'Triangle', diamond: 'Diamond',
};

const CODE_SIZES = [
  { label: 'S', value: 13 },
  { label: 'M', value: 16 },
  { label: 'L', value: 20 },
  { label: 'XL', value: 26 },
];

export type SelectionAction = 'duplicate' | 'delete' | 'front' | 'back';

/** What the selection panel shows, read from the first selected object. */
function selectionSettings(objs: CanvasObject[]): { keys: ToolSettingKey[]; values: Partial<Settings> } {
  const o = objs[0];
  const keys = new Set<ToolSettingKey>();
  const values: Partial<Settings> = {};
  for (const x of objs) {
    switch (x.type) {
      case 'stroke': keys.add('color').add('size').add('opacity'); break;
      case 'shape': keys.add('color').add('size').add('opacity').add('fill'); break;
      case 'text': keys.add('color').add('fontSize'); break;
      case 'equation': keys.add('color'); break;
      case 'code': keys.add('fontSize').add('codeLanguage').add('codeTheme'); break;
    }
  }
  switch (o?.type) {
    case 'stroke': Object.assign(values, { color: o.color, size: o.size, opacity: o.opacity }); break;
    case 'shape': Object.assign(values, { color: o.stroke, size: o.strokeWidth, opacity: o.opacity, fill: o.fill }); break;
    case 'text': Object.assign(values, { color: o.color, fontSize: o.fontSize }); break;
    case 'equation': Object.assign(values, { color: o.color }); break;
    case 'code': Object.assign(values, { fontSize: o.fontSize, codeLanguage: o.language, codeTheme: o.theme }); break;
  }
  return { keys: [...keys], values };
}

export default function ToolSettings({
  tool,
  settings,
  onChange,
  background,
  onBackground,
  selection = [],
  onStyle,
  onSelectionAction,
}: {
  tool: ToolDefinition;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  background: BackgroundKind;
  onBackground: (bg: BackgroundKind) => void;
  /** Selected objects (select tool). When non-empty, the panel edits them. */
  selection?: CanvasObject[];
  onStyle?: (patch: StylePatch) => void;
  onSelectionAction?: (action: SelectionAction) => void;
}) {
  const editingSelection = tool.id === 'select' && selection.length > 0 && !!onStyle;
  const sel = editingSelection ? selectionSettings(selection) : null;
  const shown: Settings = sel ? { ...settings, ...sel.values } : settings;
  const keys: ToolSettingKey[] = sel ? sel.keys : tool.settings;
  const has = (k: ToolSettingKey) => keys.includes(k);
  const change = (patch: Partial<Settings>) => {
    if (!sel) return onChange(patch);
    const style: StylePatch = {};
    if (patch.color !== undefined) style.color = patch.color;
    if (patch.size !== undefined) style.size = patch.size;
    if (patch.opacity !== undefined) style.opacity = patch.opacity;
    if (patch.fill !== undefined) style.fill = patch.fill;
    if (patch.fontSize !== undefined) style.fontSize = patch.fontSize;
    if (patch.codeLanguage !== undefined) style.codeLanguage = patch.codeLanguage;
    if (patch.codeTheme !== undefined) style.codeTheme = patch.codeTheme;
    onStyle!(style);
  };

  const isPaletteColor = PALETTE.some((c) => c.value.toLowerCase() === shown.color.toLowerCase());
  const sizeLabel = tool.id === 'eraser' ? 'Eraser size' : tool.id === 'shape' || tool.id === 'arrow' ? 'Line width' : 'Size';
  const sizeRange = tool.id === 'highlighter' ? [8, 48] : tool.id === 'eraser' ? [6, 80] : [1, 32];
  const title = sel ? (selection.length === 1 ? 'Selection' : `${selection.length} selected`) : tool.label;

  return (
    <aside className="st-settings" aria-label={`${title} settings`} data-no-shortcuts-nav>
      <h3>{title}</h3>

      {has('shapeKind') && (
        <div className="st-set" role="group" aria-label="Shape">
          <div className="st-set-label">Shape</div>
          <div className="st-chip-row">
            {SHAPE_KINDS.map((s) => (
              <button key={s} className="st-chip" aria-pressed={shown.shapeKind === s} onClick={() => change({ shapeKind: s })}>
                {SHAPE_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
      )}

      {has('dsKind') && (
        <div className="st-set" role="group" aria-label="Data structure">
          <div className="st-set-label">Piece</div>
          <div className="st-chip-row">
            {DS_KINDS.map((k) => (
              <button key={k.id} className="st-chip" aria-pressed={shown.dsKind === k.id} onClick={() => change({ dsKind: k.id })}>
                {k.label}
              </button>
            ))}
          </div>
          <p className="st-hint">Click to place a piece. Drag from one piece to another to link them, or into empty space to add the next one. Double-click to edit values.</p>
        </div>
      )}

      {has('flowKind') && (
        <div className="st-set" role="group" aria-label="Flowchart step">
          <div className="st-set-label">Step</div>
          <div className="st-chip-row">
            {FLOW_KINDS.map((k) => (
              <button key={k.id} className="st-chip" aria-pressed={shown.flowKind === k.id} onClick={() => change({ flowKind: k.id })}>
                {k.label}
              </button>
            ))}
          </div>
          <p className="st-hint">Click to place a step. Drag from a step to connect it; double-click a step or arrow to label it.</p>
        </div>
      )}

      {has('codeLanguage') && (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-code-lang"><span>Language</span></label>
          <select
            id="st-code-lang"
            className="st-select"
            value={shown.codeLanguage}
            onChange={(e) => change({ codeLanguage: e.target.value as Settings['codeLanguage'] })}
          >
            {CODE_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </div>
      )}

      {has('codeTheme') && (
        <div className="st-set" role="group" aria-label="Code theme">
          <div className="st-set-label">Theme</div>
          <div className="st-seg" style={{ width: '100%' }}>
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} style={{ flex: 1 }} aria-pressed={shown.codeTheme === t} onClick={() => change({ codeTheme: t })}>
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </div>
      )}

      {has('fontSize') && (has('codeLanguage') || has('codeTheme')) && !has('color') ? (
        <div className="st-set" role="group" aria-label="Code size">
          <div className="st-set-label">Text size</div>
          <div className="st-seg" style={{ width: '100%' }}>
            {CODE_SIZES.map((f) => (
              <button key={f.label} style={{ flex: 1 }} aria-pressed={shown.fontSize === f.value} onClick={() => change({ fontSize: f.value })}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
      ) : has('fontSize') ? (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-font">
            <span>Text size</span>
            <span>{Math.round(shown.fontSize)}px</span>
          </label>
          <input
            id="st-font" type="range" min={12} max={96} step={1}
            value={Math.min(96, Math.max(12, Math.round(shown.fontSize)))}
            onChange={(e) => change({ fontSize: Number(e.target.value) })}
          />
        </div>
      ) : null}

      {has('color') && (
        <div className="st-set" role="group" aria-label="Colour">
          <div className="st-set-label">Colour</div>
          <div className="st-swatches">
            {PALETTE.map((c) => (
              <button
                key={c.value}
                className="st-swatch"
                style={{ background: c.value }}
                aria-label={c.name}
                aria-pressed={shown.color.toLowerCase() === c.value.toLowerCase()}
                data-tip={c.name}
                data-tip-side="top"
                onClick={() => change({ color: c.value })}
              />
            ))}
            <label
              className="st-swatch st-swatch-custom"
              aria-pressed={!isPaletteColor}
              data-tip="Custom colour"
              data-tip-side="top"
              style={!isPaletteColor ? { background: shown.color } : undefined}
            >
              <input
                type="color"
                aria-label="Custom colour"
                value={/^#[0-9a-f]{6}$/i.test(shown.color) ? shown.color : '#000000'}
                onChange={(e) => change({ color: e.target.value })}
              />
            </label>
          </div>
        </div>
      )}

      {has('eraserMode') && (
        <div className="st-set" role="group" aria-label="Eraser mode">
          <div className="st-set-label">Erase</div>
          <div className="st-seg" style={{ width: '100%' }}>
            <button style={{ flex: 1 }} aria-pressed={shown.eraserMode === 'partial'} onClick={() => change({ eraserMode: 'partial' })} data-tip="Cut through ink, leaving the rest" data-tip-side="top">
              Partial
            </button>
            <button style={{ flex: 1 }} aria-pressed={shown.eraserMode === 'object'} onClick={() => change({ eraserMode: 'object' })} data-tip="Remove whole items you touch" data-tip-side="top">
              Whole item
            </button>
          </div>
        </div>
      )}

      {has('size') && (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-size">
            <span>{sizeLabel}</span>
            <span>{Math.round(shown.size)}px</span>
          </label>
          <input
            id="st-size" type="range" min={sizeRange[0]} max={sizeRange[1]} step={1}
            value={Math.min(sizeRange[1], Math.max(sizeRange[0], Math.round(shown.size)))}
            onChange={(e) => change({ size: Number(e.target.value) })}
          />
        </div>
      )}

      {has('opacity') && (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-opacity">
            <span>Opacity</span>
            <span>{Math.round(shown.opacity * 100)}%</span>
          </label>
          <input
            id="st-opacity" type="range" min={10} max={100} step={5}
            value={Math.round(shown.opacity * 100)}
            onChange={(e) => change({ opacity: Number(e.target.value) / 100 })}
          />
        </div>
      )}

      {has('fill') && (
        <div className="st-set">
          <label className="st-toggle">
            <input
              type="checkbox"
              checked={shown.fill !== null}
              onChange={(e) => change({ fill: e.target.checked ? `${shown.color.slice(0, 7)}33` : null })}
            />
            Fill shape
          </label>
        </div>
      )}

      {has('outline') && (
        <div className="st-set">
          <label className="st-toggle">
            <input
              type="checkbox"
              checked={shown.outline}
              disabled={shown.fill === null}
              onChange={(e) => change({ outline: e.target.checked })}
            />
            Outline{shown.fill === null ? ' (always on without a fill)' : ''}
          </label>
        </div>
      )}

      {has('smoothing') && (
        <div className="st-set" role="group" aria-label="Smoothing">
          <div className="st-set-label">Smoothing</div>
          <div className="st-seg" style={{ width: '100%' }}>
            {SMOOTHING_PRESETS.map((p) => (
              <button
                key={p}
                style={{ flex: 1 }}
                aria-pressed={shown.smoothing === p}
                onClick={() => change({ smoothing: p })}
                data-tip={PRESET_HELP[p]}
                data-tip-side="top"
              >
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}

      {sel && onSelectionAction && (
        <div className="st-set" role="group" aria-label="Arrange">
          <div className="st-set-label">Arrange</div>
          <div className="st-row">
            <button className="btn-icon" onClick={() => onSelectionAction('back')} aria-label="Send to back" data-tip="Send to back (Ctrl+Shift+[)" data-tip-side="top"><ArrowDownToLine size={16} /></button>
            <button className="btn-icon" onClick={() => onSelectionAction('front')} aria-label="Bring to front" data-tip="Bring to front (Ctrl+Shift+])" data-tip-side="top"><ArrowUpToLine size={16} /></button>
            <button className="btn-icon" onClick={() => onSelectionAction('duplicate')} aria-label="Duplicate" data-tip="Duplicate (Ctrl+D)" data-tip-side="top"><Copy size={16} /></button>
            <button className="btn-icon" onClick={() => onSelectionAction('delete')} aria-label="Delete" data-tip="Delete" data-tip-side="top"><Trash2 size={16} /></button>
          </div>
        </div>
      )}

      {!keys.length && !sel && <p style={{ margin: 0, color: 'var(--st-muted)' }}>No settings for this tool.</p>}

      <div className="st-set" role="group" aria-label="Page background" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--st-line)' }}>
        <div className="st-set-label">Page background</div>
        <div className="st-bg-picker">
          {BACKGROUNDS.map((bg) => (
            <button
              key={bg}
              className="st-bg-swatch"
              aria-label={BACKGROUND_SPECS[bg].label}
              aria-pressed={background === bg}
              data-tip={BACKGROUND_SPECS[bg].label}
              data-tip-side="top"
              style={backgroundCss(bg, { x: 0, y: 0, scale: 0.35 })}
              onClick={() => onBackground(bg)}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}
