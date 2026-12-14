// Canvas backgrounds (B5.2). One definition drives both the on-screen Background
// component (CSS repeating tiles) and exports (SVG patterns), so they always match.

import type { CSSProperties } from 'react';
import type { BackgroundKind } from './model';

export interface BackgroundSpec {
  label: string;
  /** Page colour. */
  paper: string;
  /** Colour of dots/lines. */
  ink: string;
  /** Tile size in page units. */
  tile: number;
  /** Default ink colour for new strokes on this background. */
  inkOnPage: string;
}

export const BACKGROUND_SPECS: Record<BackgroundKind, BackgroundSpec> = {
  plain: { label: 'Plain white', paper: '#ffffff', ink: 'transparent', tile: 0, inkOnPage: '#17171a' },
  dots: { label: 'Dotted grid', paper: '#ffffff', ink: '#c4c8d2', tile: 32, inkOnPage: '#17171a' },
  grid: { label: 'Square grid', paper: '#ffffff', ink: '#e1e5ee', tile: 32, inkOnPage: '#17171a' },
  ruled: { label: 'Ruled notebook', paper: '#fffdf6', ink: '#cfdcf2', tile: 40, inkOnPage: '#17171a' },
  dark: { label: 'Dark board', paper: '#1d2a26', ink: 'transparent', tile: 0, inkOnPage: '#f4f4ef' },
};

/** Left margin line of the ruled background, in page units. */
export const RULED_MARGIN = 96;
export const RULED_MARGIN_COLOR = '#f2b8b8';

export function isDarkBackground(kind: BackgroundKind): boolean {
  return kind === 'dark';
}

/**
 * CSS for the on-screen background at a given viewport. Tiles repeat with
 * background-size and stay aligned with the page by offsetting background-position.
 */
export function backgroundCss(
  kind: BackgroundKind,
  viewport: { x: number; y: number; scale: number }
): CSSProperties {
  const spec = BACKGROUND_SPECS[kind];
  const tile = spec.tile * viewport.scale;
  const pos = `${viewport.x}px ${viewport.y}px`;
  // Hide very dense patterns when zoomed far out; they would just turn grey.
  if (!tile || tile < 6) return { backgroundColor: spec.paper };
  const line = Math.max(1, viewport.scale);
  switch (kind) {
    case 'dots': {
      const r = Math.max(1, 1.6 * viewport.scale);
      return {
        backgroundColor: spec.paper,
        backgroundImage: `radial-gradient(circle, ${spec.ink} ${r}px, transparent ${r + 0.5}px)`,
        backgroundSize: `${tile}px ${tile}px`,
        backgroundPosition: `${viewport.x - tile / 2}px ${viewport.y - tile / 2}px`,
      };
    }
    case 'grid':
      return {
        backgroundColor: spec.paper,
        backgroundImage: `linear-gradient(${spec.ink} ${line}px, transparent ${line}px), linear-gradient(90deg, ${spec.ink} ${line}px, transparent ${line}px)`,
        backgroundSize: `${tile}px ${tile}px`,
        backgroundPosition: pos,
      };
    case 'ruled': {
      const margin = viewport.x + RULED_MARGIN * viewport.scale;
      return {
        backgroundColor: spec.paper,
        backgroundImage: `linear-gradient(90deg, transparent ${margin}px, ${RULED_MARGIN_COLOR} ${margin}px, ${RULED_MARGIN_COLOR} ${margin + line}px, transparent ${margin + line}px), linear-gradient(transparent ${tile - line}px, ${spec.ink} ${tile - line}px)`,
        backgroundSize: `100% 100%, 100% ${tile}px`,
        backgroundPosition: `0 0, 0 ${viewport.y}px`,
        backgroundRepeat: 'no-repeat, repeat',
      };
    }
    default:
      return { backgroundColor: spec.paper };
  }
}

/** SVG markup (defs + fill rect) for a background, used when exporting a page. */
export function backgroundSvg(kind: BackgroundKind, width: number, height: number): string {
  const spec = BACKGROUND_SPECS[kind];
  const paper = `<rect x="0" y="0" width="${width}" height="${height}" fill="${spec.paper}"/>`;
  const t = spec.tile;
  switch (kind) {
    case 'dots':
      return (
        `<defs><pattern id="bg-dots" width="${t}" height="${t}" patternUnits="userSpaceOnUse">` +
        `<circle cx="0" cy="0" r="1.6" fill="${spec.ink}"/><circle cx="${t}" cy="0" r="1.6" fill="${spec.ink}"/>` +
        `<circle cx="0" cy="${t}" r="1.6" fill="${spec.ink}"/><circle cx="${t}" cy="${t}" r="1.6" fill="${spec.ink}"/>` +
        `</pattern></defs>${paper}<rect width="${width}" height="${height}" fill="url(#bg-dots)"/>`
      );
    case 'grid':
      return (
        `<defs><pattern id="bg-grid" width="${t}" height="${t}" patternUnits="userSpaceOnUse">` +
        `<path d="M ${t} 0 L 0 0 0 ${t}" fill="none" stroke="${spec.ink}" stroke-width="1"/>` +
        `</pattern></defs>${paper}<rect width="${width}" height="${height}" fill="url(#bg-grid)"/>`
      );
    case 'ruled':
      return (
        `<defs><pattern id="bg-ruled" width="${width}" height="${t}" patternUnits="userSpaceOnUse">` +
        `<line x1="0" y1="${t - 0.5}" x2="${width}" y2="${t - 0.5}" stroke="${spec.ink}" stroke-width="1"/>` +
        `</pattern></defs>${paper}<rect width="${width}" height="${height}" fill="url(#bg-ruled)"/>` +
        `<line x1="${RULED_MARGIN}" y1="0" x2="${RULED_MARGIN}" y2="${height}" stroke="${RULED_MARGIN_COLOR}" stroke-width="1.5"/>`
      );
    default:
      return paper;
  }
}
