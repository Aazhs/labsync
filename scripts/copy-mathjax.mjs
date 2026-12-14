// Copies MathJax 4 (SVG output) into public/mathjax so Faculty Studio can load it
// on demand from this site, with no CDN. Runs before `next dev` and `next build`.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mathjax');
const copies = [
  ['node_modules/mathjax/tex-svg.js', 'tex-svg.js'],
  // Glyph data MathJax fetches when an equation uses less common characters.
  ['node_modules/@mathjax/mathjax-newcm-font/svg/dynamic', 'fonts/mathjax-newcm-font/svg/dynamic'],
];

for (const [from, to] of copies) {
  const src = join(root, from);
  if (!existsSync(src)) {
    console.warn(`[copy-mathjax] ${from} is missing; run npm install. Equations will not render.`);
    continue;
  }
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}
