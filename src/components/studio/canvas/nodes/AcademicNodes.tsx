'use client';

import { useMemo } from 'react';
import { Arrow, Circle, Group, Line, Rect, Shape, Text } from 'react-konva';
import type Konva from 'konva';
import { DS_CAPTION, dsCaptions, dsCells, isCircular } from '@/lib/studio/dataStructures';
import { flowFontSize, flowPolygon } from '@/lib/studio/flowchart';
import { edgeEndpoints, type EdgeObject } from '@/lib/studio/geometry';
import { CODE_LANGUAGE_LABEL, CODE_THEMES, codeLayout, highlightCode } from '@/lib/studio/highlight';
import type { CanvasObject, CodeObject, DataStructureNodeObject, FlowNodeObject } from '@/lib/studio/model';

/**
 * Renderers for the programming and academic objects. Each draws at its object's local
 * origin; ObjectNode positions it. Everything is drawn on the canvas (no DOM), so it
 * appears exactly the same in exports.
 */

export interface Fonts {
  sans: string;
  mono: string;
}

const INK = '#1f2330';
const MUTED = '#6b7080';
const ACCENT = '#2450d6';

// ─── Code block ─────────────────────────────────────────────────────────────

export function CodeBody({ code, fonts }: { code: CodeObject; fonts: Fonts }) {
  const lines = useMemo(() => highlightCode(code.code, code.language), [code.code, code.language]);
  const theme = CODE_THEMES[code.theme];
  return (
    <Shape
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(context: Konva.Context) => {
        const ctx = context._context;
        const fs = code.fontSize;
        const L = codeLayout(code.code, fs);
        const w = Math.max(code.width, L.width);
        const h = Math.max(code.height, L.height);
        const r = Math.min(10, fs * 0.6);

        // Card
        ctx.beginPath();
        ctx.roundRect(0, 0, w, h, r);
        ctx.fillStyle = theme.background;
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = theme.header;
        ctx.fillRect(0, 0, w, L.header);
        ctx.restore();
        ctx.lineWidth = 1;
        ctx.strokeStyle = theme.border;
        ctx.stroke();

        // Header: window dots and the language
        ctx.textBaseline = 'middle';
        const dotR = fs * 0.22;
        ['#ff6b6b', '#ffc24b', '#3ecf74'].forEach((c, i) => {
          ctx.beginPath();
          ctx.arc(L.padX + dotR + i * dotR * 3, L.header / 2, dotR, 0, Math.PI * 2);
          ctx.fillStyle = c;
          ctx.fill();
        });
        ctx.font = `500 ${fs * 0.72}px ${fonts.sans}`;
        ctx.fillStyle = theme.label;
        ctx.textAlign = 'right';
        ctx.fillText(CODE_LANGUAGE_LABEL[code.language], w - L.padX, L.header / 2);

        // Line numbers and code
        ctx.textAlign = 'left';
        ctx.font = `${fs}px ${fonts.mono}`;
        lines.forEach((runs, i) => {
          const y = L.header + L.padY + L.lineHeight * (i + 0.5);
          ctx.fillStyle = theme.gutter;
          ctx.textAlign = 'right';
          ctx.fillText(String(i + 1), L.padX + L.gutter - L.charWidth, y);
          ctx.textAlign = 'left';
          let x = L.padX + L.gutter;
          for (const run of runs) {
            ctx.fillStyle = run.token ? theme.tokens[run.token] : theme.text;
            ctx.fillText(run.text, x, y);
            x += run.text.length * L.charWidth;
          }
        });
      }}
    />
  );
}

// ─── Data structures ────────────────────────────────────────────────────────

export function DsBody({ node, fonts }: { node: DataStructureNodeObject; fonts: Fonts }) {
  const cells = dsCells(node);
  const circular = isCircular(node.kind);
  const cellH = cells[0]?.height ?? node.height;
  const fs = Math.max(9, Math.min(cellH * 0.38, (cells[0]?.width ?? node.width) * 0.32));
  const captionFs = Math.max(8, (node.height / (node.kind === 'arrayCell' || node.kind === 'queue' ? 48 + DS_CAPTION : 48)) * 12);

  return (
    <Group listening={false}>
      {circular ? (
        <>
          <Circle
            x={node.width / 2}
            y={node.height / 2}
            radius={Math.min(node.width, node.height) / 2}
            fill={node.kind === 'graphVertex' ? '#f3edff' : '#eaf0fd'}
            stroke={node.kind === 'graphVertex' ? '#6a45d1' : ACCENT}
            strokeWidth={2}
          />
          <Text
            text={node.values[0] ?? ''}
            width={node.width}
            height={node.height}
            align="center"
            verticalAlign="middle"
            fontSize={fs}
            fontFamily={fonts.sans}
            fontStyle="600"
            fill={INK}
          />
        </>
      ) : (
        cells.map((c, i) => (
          <Group key={i} x={c.x} y={c.y}>
            <Rect width={c.width} height={c.height} fill={c.role === 'pointer' ? '#f3f5f9' : '#ffffff'} stroke={INK} strokeWidth={1.75} />
            {c.role === 'pointer' ? (
              <Circle x={c.width / 2} y={c.height / 2} radius={Math.max(2.5, c.height * 0.08)} fill={INK} />
            ) : (
              <Text
                text={c.text}
                width={c.width}
                height={c.height}
                align="center"
                verticalAlign="middle"
                fontSize={fs}
                fontFamily={fonts.mono}
                fill={INK}
                wrap="none"
                ellipsis
              />
            )}
          </Group>
        ))
      )}
      {dsCaptions(node).map((c, i) => (
        <Text
          key={i}
          text={c.text}
          x={c.x - 40}
          width={80}
          y={node.height - DS_CAPTION * (node.height / (48 + DS_CAPTION)) + 3}
          align="center"
          fontSize={captionFs}
          fontFamily={fonts.mono}
          fill={MUTED}
        />
      ))}
      {node.kind === 'stack' && node.label && (
        <Text text={`← ${node.label}`} x={node.width + 8} y={cells[0].height / 2 - fs * 0.45} fontSize={fs * 0.85} fontFamily={fonts.sans} fill={ACCENT} />
      )}
      {node.kind !== 'stack' && node.label && (
        <Text text={node.label} y={-fs * 1.3} fontSize={fs * 0.85} fontFamily={fonts.sans} fontStyle="600" fill={ACCENT} />
      )}
    </Group>
  );
}

// ─── Flowchart steps ────────────────────────────────────────────────────────

const FLOW_COLOURS: Record<FlowNodeObject['kind'], { fill: string; stroke: string }> = {
  terminal: { fill: '#e7f6ec', stroke: '#178a4c' },
  process: { fill: '#eaf0fd', stroke: '#2450d6' },
  decision: { fill: '#fff6db', stroke: '#b07a00' },
  io: { fill: '#f3edff', stroke: '#6a45d1' },
};

export function FlowBody({ node, fonts }: { node: FlowNodeObject; fonts: Fonts }) {
  const { fill, stroke } = FLOW_COLOURS[node.kind];
  const poly = flowPolygon(node);
  const fs = flowFontSize(node);
  const textW = node.kind === 'decision' ? node.width * 0.62 : node.width * 0.86;
  return (
    <Group listening={false}>
      {poly ? (
        <Line points={poly} closed fill={fill} stroke={stroke} strokeWidth={2} lineJoin="round" />
      ) : (
        <Rect
          width={node.width}
          height={node.height}
          cornerRadius={node.kind === 'terminal' ? node.height / 2 : 6}
          fill={fill}
          stroke={stroke}
          strokeWidth={2}
        />
      )}
      <Text
        text={node.label}
        x={(node.width - textW) / 2}
        width={textW}
        height={node.height}
        align="center"
        verticalAlign="middle"
        fontSize={fs}
        fontFamily={fonts.sans}
        fill={INK}
        lineHeight={1.2}
      />
    </Group>
  );
}

// ─── Connectors ─────────────────────────────────────────────────────────────

export function EdgeBody({ edge, byId, fonts }: { edge: EdgeObject; byId: Map<string, CanvasObject>; fonts: Fonts }) {
  const g = edgeEndpoints(edge, byId);
  if (!g) return null;
  const directed = edge.type === 'flowEdge' || edge.directed;
  const colour = INK;
  const mid = { x: (g.from.x + g.to.x) / 2, y: (g.from.y + g.to.y) / 2 };
  const fs = 13;
  const labelW = Math.max(24, edge.label.length * fs * 0.6 + 12);
  return (
    <Group listening={false}>
      {directed ? (
        <Arrow points={[g.from.x, g.from.y, g.to.x, g.to.y]} stroke={colour} fill={colour} strokeWidth={2} pointerLength={10} pointerWidth={10} lineCap="round" />
      ) : (
        <Line points={[g.from.x, g.from.y, g.to.x, g.to.y]} stroke={colour} strokeWidth={2} lineCap="round" />
      )}
      {g.fromPointer && <Circle x={g.from.x} y={g.from.y} radius={3.5} fill={colour} />}
      {edge.label && (
        <Group x={mid.x - labelW / 2} y={mid.y - fs}>
          <Rect width={labelW} height={fs * 2} fill="#ffffff" cornerRadius={4} opacity={0.92} />
          <Text text={edge.label} width={labelW} height={fs * 2} align="center" verticalAlign="middle" fontSize={fs} fontFamily={fonts.sans} fontStyle="600" fill={MUTED} />
        </Group>
      )}
    </Group>
  );
}
