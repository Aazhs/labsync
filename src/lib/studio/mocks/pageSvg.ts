// Mock page renderer (stands in for Person A's DrawingEngine until it lands).
// Turns a page's objects into SVG markup. The mock canvas shows it on screen and
// mockRenderPage rasterises the same markup, so screen and export always agree.

import { getStroke } from 'perfect-freehand';
import { objectBounds } from '../model';
import type { CanvasObject, CodeObject, DsNodeObject, FlowNodeObject, Page, ShapeObject, StrokeObject } from '../model';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SANS = "'IBM Plex Sans', 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'IBM Plex Mono', Consolas, 'Courier New', monospace";

const PRESET_OPTIONS = {
  precise: { thinning: 0.35, smoothing: 0.3, streamline: 0.25 },
  balanced: { thinning: 0.55, smoothing: 0.55, streamline: 0.5 },
  smooth: { thinning: 0.6, smoothing: 0.8, streamline: 0.75 },
} as const;

/** Rebuilds a stroke's outline from its raw points (outlines are never saved). */
export function strokePath(s: StrokeObject): string {
  const simulate = s.points.every((p) => p[2] === 0.5);
  const opts = s.tool === 'highlighter'
    ? { size: s.size, thinning: 0, smoothing: 0.5, streamline: 0.5, simulatePressure: false }
    : { size: s.size, ...PRESET_OPTIONS[s.preset], simulatePressure: simulate };
  const outline = getStroke(s.points, { ...opts, last: true });
  if (!outline.length) return '';
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0.toFixed(2), y0.toFixed(2), ((x0 + x1) / 2).toFixed(2), ((y0 + y1) / 2).toFixed(2));
      return acc;
    },
    ['M', ...outline[0].map((n) => n.toFixed(2)), 'Q']
  );
  return d.join(' ') + ' Z';
}

function strokeSvg(s: StrokeObject): string {
  const d = strokePath(s);
  if (!d) return '';
  const blend = s.tool === 'highlighter' ? ' style="mix-blend-mode:multiply"' : '';
  return `<path d="${d}" fill="${esc(s.color)}" fill-opacity="${s.opacity}"${blend}/>`;
}

function shapeSvg(o: ShapeObject): string {
  const { width: w, height: h } = o;
  const stroke = o.strokeWidth > 0 ? `stroke="${esc(o.stroke)}" stroke-width="${o.strokeWidth}"` : 'stroke="none"';
  const fill = `fill="${o.fill ? esc(o.fill) : 'none'}"`;
  const attrs = `${stroke} ${fill} stroke-linejoin="round" stroke-linecap="round"`;
  switch (o.shape) {
    case 'rect':
      return `<rect x="0" y="0" width="${w}" height="${h}" rx="4" ${attrs}/>`;
    case 'ellipse':
      return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.abs(w / 2)}" ry="${Math.abs(h / 2)}" ${attrs}/>`;
    case 'triangle':
      return `<polygon points="${w / 2},0 ${w},${h} 0,${h}" ${attrs}/>`;
    case 'diamond':
      return `<polygon points="${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}" ${attrs}/>`;
    case 'line':
      return `<line x1="0" y1="0" x2="${w}" y2="${h}" ${stroke} stroke-linecap="round"/>`;
    case 'arrow': {
      const angle = Math.atan2(h, w);
      const head = Math.max(10, o.strokeWidth * 4);
      const a1 = angle + Math.PI * 0.85, a2 = angle - Math.PI * 0.85;
      return (
        `<line x1="0" y1="0" x2="${w}" y2="${h}" ${stroke} stroke-linecap="round"/>` +
        `<polyline points="${w + head * Math.cos(a1)},${h + head * Math.sin(a1)} ${w},${h} ${w + head * Math.cos(a2)},${h + head * Math.sin(a2)}" fill="none" ${stroke} stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
  }
}

const KEYWORDS = new Set(
  ('auto bool break case char class const continue default delete do double else enum extern false float for if ' +
    'include int long namespace new nullptr private protected public return short signed sizeof static struct switch ' +
    'template this true typedef unsigned using void while def elif import from in is lambda None not or and pass ' +
    'self True False let var function const println String boolean final').split(' ')
);

/** Minimal syntax colouring for code blocks (Person A owns real highlighting). */
function highlightLine(line: string): string {
  const out: string[] = [];
  const re = /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|(\s+)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const [tok, comment, str, num, word] = m;
    if (comment && (comment.startsWith('//') || /^#\s*(include|define|pragma)/.test(comment) === false))
      out.push(`<tspan fill="#7c8597" font-style="italic">${esc(tok)}</tspan>`);
    else if (comment) out.push(`<tspan fill="#c792ea">${esc(tok)}</tspan>`);
    else if (str) out.push(`<tspan fill="#a5d6a7">${esc(tok)}</tspan>`);
    else if (num) out.push(`<tspan fill="#f78c6c">${esc(tok)}</tspan>`);
    else if (word && KEYWORDS.has(word)) out.push(`<tspan fill="#82aaff" font-weight="600">${esc(tok)}</tspan>`);
    else out.push(esc(tok));
  }
  return out.join('');
}

function codeSvg(o: CodeObject): string {
  const lh = o.fontSize * 1.45;
  const lines = o.code.split('\n');
  const body = lines
    .map((l, i) => `<text x="16" y="${44 + i * lh}" xml:space="preserve">${highlightLine(l)}</text>`)
    .join('');
  return (
    `<rect width="${o.width}" height="${o.height}" rx="8" fill="#1b2130"/>` +
    `<rect width="${o.width}" height="26" rx="8" fill="#252c3d"/><rect y="18" width="${o.width}" height="8" fill="#252c3d"/>` +
    `<text x="12" y="17" font-family="${MONO}" font-size="11" fill="#9aa3b5">${esc(o.language.toUpperCase())}</text>` +
    `<g font-family="${MONO}" font-size="${o.fontSize}" fill="#e6e9f0">${body}</g>`
  );
}

function flowNodeSvg(o: FlowNodeObject): string {
  const { width: w, height: h } = o;
  const st = `fill="${esc(o.fill)}" stroke="${esc(o.stroke)}" stroke-width="2"`;
  const shape =
    o.shape === 'decision'
      ? `<polygon points="${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}" ${st}/>`
      : o.shape === 'terminal'
        ? `<rect width="${w}" height="${h}" rx="${h / 2}" ${st}/>`
        : o.shape === 'io'
          ? `<polygon points="${w * 0.15},0 ${w},0 ${w * 0.85},${h} 0,${h}" ${st}/>`
          : `<rect width="${w}" height="${h}" rx="4" ${st}/>`;
  return (
    shape +
    `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="central" font-family="${SANS}" font-size="18" fill="${esc(o.stroke)}">${esc(o.label)}</text>`
  );
}

function dsNodeSvg(o: DsNodeObject): string {
  const { width: w, height: h } = o;
  const cells = o.kind === 'listNode' || o.kind === 'treeNode' ? 1 : Math.max(1, o.values.length);
  const cw = w / cells;
  const parts: string[] = [];
  if (o.kind === 'treeNode') {
    parts.push(`<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="#fff" stroke="${esc(o.color)}" stroke-width="2.5"/>`);
  } else if (o.kind === 'listNode') {
    parts.push(
      `<rect width="${w}" height="${h}" rx="6" fill="#fff" stroke="${esc(o.color)}" stroke-width="2.5"/>` +
        `<line x1="${w * 0.66}" y1="0" x2="${w * 0.66}" y2="${h}" stroke="${esc(o.color)}" stroke-width="2"/>` +
        `<circle cx="${w * 0.83}" cy="${h / 2}" r="4" fill="${esc(o.color)}"/>`
    );
  } else {
    for (let i = 0; i < cells; i++)
      parts.push(`<rect x="${i * cw}" width="${cw}" height="${h}" fill="#fff" stroke="${esc(o.color)}" stroke-width="2"/>`);
  }
  const textW = o.kind === 'listNode' ? w * 0.66 : cw;
  const values = o.kind === 'listNode' || o.kind === 'treeNode' ? [o.values[0] ?? ''] : o.values;
  values.forEach((v, i) =>
    parts.push(
      `<text x="${i * textW + textW / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="central" font-family="${MONO}" font-size="20" fill="#17171a">${esc(v)}</text>`
    )
  );
  return parts.join('');
}

function center(o: CanvasObject | undefined): [number, number] | null {
  if (!o || !('width' in o) || !('height' in o)) return null;
  return [o.x + o.width / 2, o.y + o.height / 2];
}

/** Point where the segment from the box centre towards (tx,ty) leaves the box. */
function edgePoint(o: CanvasObject & { width: number; height: number }, tx: number, ty: number): [number, number] {
  const cx = o.x + o.width / 2, cy = o.y + o.height / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = Math.abs(dx) / (o.width / 2), sy = Math.abs(dy) / (o.height / 2);
  const k = 1 / Math.max(sx, sy);
  return [cx + dx * k, cy + dy * k];
}

function connectorSvg(from: CanvasObject | undefined, to: CanvasObject | undefined, color: string, label?: string) {
  const a = center(from), b = center(to);
  if (!a || !b) return '';
  const [x1, y1] = edgePoint(from as never, b[0], b[1]);
  const [x2, y2] = edgePoint(to as never, a[0], a[1]);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 12;
  const p1 = [x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45)];
  const p2 = [x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45)];
  const c = esc(color);
  return (
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="2.5"/>` +
    `<polygon points="${x2},${y2} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}" fill="${c}"/>` +
    (label
      ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 8}" text-anchor="middle" font-family="${SANS}" font-size="15" fill="${c}">${esc(label)}</text>`
      : '')
  );
}

/** Equation SVG with its outer <svg> sized and positioned in page units. */
function equationSvg(svg: string, w: number, h: number, color: string): string {
  return svg
    .replace(/currentColor/g, esc(color))
    .replace(/^<svg\b([^>]*)>/, (_m, attrs: string) => {
      const cleaned = attrs.replace(/\s(width|height|x|y|style)="[^"]*"/g, '');
      return `<svg${cleaned} x="0" y="0" width="${w}" height="${h}" overflow="visible">`;
    });
}

export function objectSvg(o: CanvasObject, byId: Map<string, CanvasObject>): string {
  if (o.type === 'flowEdge' || o.type === 'dsEdge')
    return connectorSvg(byId.get(o.from), byId.get(o.to), o.color, o.type === 'flowEdge' ? o.label : undefined);
  let inner: string;
  switch (o.type) {
    case 'stroke': inner = strokeSvg(o); break;
    case 'shape': inner = `<g opacity="${o.opacity}">${shapeSvg(o)}</g>`; break;
    case 'text':
      inner = `<text font-family="${SANS}" font-size="${o.fontSize}" fill="${esc(o.color)}"${o.bold ? ' font-weight="600"' : ''}>${o.text
        .split('\n')
        .map((l, i) => `<tspan x="0" y="${o.fontSize * (i + 1) * 1.2}" xml:space="preserve">${esc(l) || ' '}</tspan>`)
        .join('')}</text>`;
      break;
    case 'code': inner = codeSvg(o); break;
    case 'flowNode': inner = flowNodeSvg(o); break;
    case 'equation': inner = equationSvg(o.svg, o.width, o.height, o.color); break;
    case 'dsNode': inner = dsNodeSvg(o); break;
  }
  const bb = objectBounds(o);
  const b = { w: bb.width, h: bb.height };
  const rot = o.rotation ? ` rotate(${o.rotation} ${b.w / 2} ${b.h / 2})` : '';
  return `<g data-id="${esc(o.id)}" transform="translate(${o.x} ${o.y})${rot}">${inner}</g>`;
}

/** SVG markup for all of a page's objects, in z order (no background). */
export function objectsSvg(page: Page): string {
  const byId = new Map(page.objects.map((o) => [o.id, o]));
  return [...page.objects].sort((a, b) => a.z - b.z).map((o) => objectSvg(o, byId)).join('');
}
