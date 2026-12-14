'use client';

// Settings panel (B4.1). Shows only what the active tool supports (from the tool
// registry). Settings are remembered per tool by the workspace. The page background
// picker is always available here too.

import { BACKGROUNDS, SHAPE_KINDS, SMOOTHING_PRESETS, type BackgroundKind, type ShapeKind, type ToolDefinition, type ToolSettings as Settings } from '@/lib/studio/model';
import { BACKGROUND_SPECS, backgroundCss } from '@/lib/studio/backgrounds';
import { PALETTE } from '@/lib/studio/shortcuts';

const PRESET_HELP: Record<Settings['preset'], string> = {
  precise: 'Precise: follows your hand closely',
  balanced: 'Balanced: light smoothing',
  smooth: 'Smooth: strong smoothing for neat lines',
};

const SHAPE_LABEL: Record<ShapeKind, string> = {
  rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', triangle: 'Triangle', diamond: 'Diamond',
};

export default function ToolSettings({
  tool,
  settings,
  onChange,
  background,
  onBackground,
}: {
  tool: ToolDefinition;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  background: BackgroundKind;
  onBackground: (bg: BackgroundKind) => void;
}) {
  const has = (k: (typeof tool.settings)[number]) => tool.settings.includes(k);
  const isPaletteColor = PALETTE.some((c) => c.value.toLowerCase() === settings.color.toLowerCase());
  const sizeLabel = tool.id === 'text' ? 'Text size' : tool.id === 'eraser' ? 'Eraser size' : tool.id === 'shape' ? 'Outline width' : 'Size';
  const sizeRange = tool.id === 'text' ? [12, 96] : tool.id === 'highlighter' ? [8, 48] : tool.id === 'eraser' ? [6, 80] : [1, 32];

  return (
    <aside className="st-settings" aria-label={`${tool.name} settings`} data-no-shortcuts-nav>
      <h3>{tool.name}</h3>

      {has('shape') && (
        <div className="st-set" role="group" aria-label="Shape">
          <div className="st-set-label">Shape</div>
          <div className="st-chip-row">
            {SHAPE_KINDS.map((s) => (
              <button key={s} className="st-chip" aria-pressed={settings.shape === s} onClick={() => onChange({ shape: s })} data-tip={SHAPE_LABEL[s]}>
                {SHAPE_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
      )}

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
                aria-pressed={settings.color.toLowerCase() === c.value.toLowerCase()}
                data-tip={c.name}
                data-tip-side="top"
                onClick={() => onChange({ color: c.value })}
              />
            ))}
            <label
              className="st-swatch st-swatch-custom"
              aria-pressed={!isPaletteColor}
              data-tip="Custom colour"
              data-tip-side="top"
              style={!isPaletteColor ? { background: settings.color } : undefined}
            >
              <input
                type="color"
                aria-label="Custom colour"
                value={/^#[0-9a-f]{6}$/i.test(settings.color) ? settings.color : '#000000'}
                onChange={(e) => onChange({ color: e.target.value })}
              />
            </label>
          </div>
        </div>
      )}

      {has('size') && (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-size">
            <span>{sizeLabel}</span>
            <span>{settings.size}px</span>
          </label>
          <input
            id="st-size" type="range" min={sizeRange[0]} max={sizeRange[1]} step={1}
            value={Math.min(sizeRange[1], Math.max(sizeRange[0], settings.size))}
            onChange={(e) => onChange({ size: Number(e.target.value) })}
          />
        </div>
      )}

      {has('opacity') && (
        <div className="st-set">
          <label className="st-set-label" htmlFor="st-opacity">
            <span>Opacity</span>
            <span>{Math.round(settings.opacity * 100)}%</span>
          </label>
          <input
            id="st-opacity" type="range" min={10} max={100} step={5}
            value={Math.round(settings.opacity * 100)}
            onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 })}
          />
        </div>
      )}

      {has('fill') && (
        <div className="st-set">
          <label className="st-toggle">
            <input
              type="checkbox"
              checked={settings.fill !== null}
              onChange={(e) => onChange({ fill: e.target.checked ? `${settings.color}33` : null })}
            />
            Fill shape
          </label>
        </div>
      )}

      {has('outline') && (
        <div className="st-set">
          <label className="st-toggle">
            <input type="checkbox" checked={settings.outline} onChange={(e) => onChange({ outline: e.target.checked })} />
            Outline
          </label>
        </div>
      )}

      {has('preset') && (
        <div className="st-set" role="group" aria-label="Smoothing">
          <div className="st-set-label">Smoothing</div>
          <div className="st-seg" style={{ width: '100%' }}>
            {SMOOTHING_PRESETS.map((p) => (
              <button
                key={p}
                style={{ flex: 1 }}
                aria-pressed={settings.preset === p}
                onClick={() => onChange({ preset: p })}
                data-tip={PRESET_HELP[p]}
                data-tip-side="top"
              >
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}

      {!tool.settings.length && <p style={{ margin: 0, color: 'var(--st-muted)' }}>No settings for this tool.</p>}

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
