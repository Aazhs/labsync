'use client';

// Equations (B5.1). MathJax 4 with SVG output, loaded only the first time an
// equation is used. It is served from /mathjax (copied there by
// scripts/copy-mathjax.mjs), so nothing is fetched from a CDN.
//
// An equation is stored as its LaTeX source plus the rendered, self-contained SVG,
// so pages draw and export sharply without MathJax and stay editable.

interface MathJaxApi {
  tex2svg(latex: string, options?: { display?: boolean }): HTMLElement;
  startup: { promise: Promise<void>; defaultReady(): void };
}

declare global {
  interface Window {
    MathJax?: unknown;
  }
}

const SCRIPT_SRC = '/mathjax/tex-svg.js';
/** Size of one ex unit, in page pixels, for equations at the default size. */
export const EQUATION_EX_PX = 14;

let loading: Promise<MathJaxApi> | null = null;

export function loadMathJax(): Promise<MathJaxApi> {
  if (loading) return loading;
  loading = new Promise<MathJaxApi>((resolve, reject) => {
    if (typeof window === 'undefined') return reject(new Error('Equations need a browser.'));
    window.MathJax = {
      loader: { paths: { fonts: '/mathjax/fonts' } },
      svg: { fontCache: 'none' },
      options: {
        enableMenu: false,
        enableEnrichment: false,
        enableSpeech: false,
        enableBraille: false,
        enableExplorer: false,
        // The menu's settings override the options above; switch the speech and
        // enrichment features off there too, so no speech worker is started.
        menuOptions: {
          settings: { enrich: false, speech: false, braille: false, collapsible: false, assistiveMml: false },
        },
      },
      startup: {
        typeset: false,
        ready() {
          const mj = window.MathJax as MathJaxApi;
          mj.startup.defaultReady();
          mj.startup.promise.then(() => resolve(mj), reject);
        },
      },
    };
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error('Could not load the equation renderer. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export interface RenderedEquation {
  /** Self-contained SVG markup, width/height in page pixels, colour = currentColor. */
  svg: string;
  width: number;
  height: number;
}

export class LatexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LatexError';
  }
}

/**
 * MathJax's synchronous call throws a "retry" error while it fetches extra font
 * data; wait for that and try again. (Its promise queue can stall if an optional
 * component fails to load, so the synchronous call is more dependable here.)
 */
async function tex2svgWithRetry(mj: MathJaxApi, latex: string, display: boolean): Promise<HTMLElement> {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      return mj.tex2svg(latex, { display });
    } catch (err) {
      const retry = (err as { retry?: Promise<unknown> }).retry;
      if (!retry) throw err;
      await retry;
    }
  }
  throw new LatexError('Could not load the fonts for this equation.');
}

const toPx = (v: string | null) => {
  const m = /^([\d.]+)ex$/.exec(v ?? '');
  return m ? parseFloat(m[1]) * EQUATION_EX_PX : 0;
};

/** Renders LaTeX to SVG. Throws LatexError with MathJax's message for bad input. */
export async function renderLatex(latex: string, display = true): Promise<RenderedEquation> {
  const source = latex.trim();
  if (!source) throw new LatexError('Type an equation first.');
  const mj = await loadMathJax();
  const container = await tex2svgWithRetry(mj, source, display);
  const svg = container.querySelector('svg');
  if (!svg) throw new LatexError('Could not draw this equation.');
  const error = svg.querySelector('[data-mjx-error]');
  if (error) throw new LatexError(error.getAttribute('data-mjx-error') || 'This LaTeX has an error.');

  const width = Math.max(1, Math.ceil(toPx(svg.getAttribute('width'))));
  const height = Math.max(1, Math.ceil(toPx(svg.getAttribute('height'))));
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.removeAttribute('style');
  svg.removeAttribute('role');
  svg.removeAttribute('focusable');
  svg.removeAttribute('aria-hidden');
  // Drop anything MathJax adds for assistive tech or interaction; keep only the drawing.
  svg.querySelectorAll('mjx-assistive-mml, title').forEach((n) => n.remove());
  return { svg: svg.outerHTML, width, height };
}

/** Starter snippets for the equation editor; also the manual test list. */
export const EQUATION_SNIPPETS: { label: string; latex: string }[] = [
  { label: 'Fraction', latex: '\\frac{a}{b}' },
  { label: 'Subscript', latex: 'x_{i}' },
  { label: 'Superscript', latex: 'x^{2}' },
  { label: 'Sum', latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}' },
  { label: 'Integral', latex: '\\int_{0}^{\\infty} e^{-x}\\,dx = 1' },
  { label: 'Big-O', latex: 'T(n) = O(n \\log n)' },
  { label: 'Square root', latex: '\\sqrt{b^2 - 4ac}' },
  { label: 'Symbols', latex: '\\alpha \\beta \\gamma \\leq \\geq \\neq \\infty \\rightarrow \\forall \\exists' },
];
