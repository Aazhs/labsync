'use client';

// Canvas background (B5.2): plain, dotted grid, square grid, ruled notebook or dark board.
// Drawn with repeating CSS tiles (no per-dot elements), offset with the viewport so it
// stays aligned with the page while zooming and panning.

import { backgroundCss } from '@/lib/studio/backgrounds';
import type { BackgroundKind, Viewport } from '@/lib/studio/model';

export default function Background({ kind, viewport }: { kind: BackgroundKind; viewport: Viewport }) {
  return <div className="st-bg" aria-hidden="true" style={backgroundCss(kind, viewport)} data-background={kind} />;
}
