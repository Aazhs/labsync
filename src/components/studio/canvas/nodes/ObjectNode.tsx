'use client';

import { memo } from 'react';
import { Arrow, Ellipse, Group, Line, Rect, Shape, Text } from 'react-konva';
import type Konva from 'konva';
import type { Affine } from '@/lib/studio/geometry';
import { TEXT_LINE_HEIGHT } from '@/lib/studio/geometry';
import type { CanvasObject, ShapeObject, StrokeObject, TextObject } from '@/lib/studio/model';
import { paintStroke, strokePath2D } from './StrokeNode';
import PlaceholderNode from './PlaceholderNode';
import { CodeBody, DsBody, EdgeBody, FlowBody, type Fonts } from './AcademicNodes';

export type { Fonts } from './AcademicNodes';

/**
 * Draws one committed object. `preview` is an optional move/resize transform applied
 * while the teacher drags, so the stored object (and its cached outline) is untouched
 * until the drag is committed.
 */

interface Props {
  object: CanvasObject;
  preview?: Affine;
  /** Only connectors need this (to find what they attach to); omit it for everything else so they don't re-render. */
  byId?: Map<string, CanvasObject>;
  fonts: Fonts;
}

function StrokeShape({ stroke }: { stroke: StrokeObject }) {
  return (
    <Shape
      opacity={stroke.opacity}
      listening={false}
      perfectDrawEnabled={false}
      globalCompositeOperation={stroke.tool === 'highlighter' ? 'multiply' : 'source-over'}
      sceneFunc={(context: Konva.Context) => paintStroke(context._context, stroke, strokePath2D(stroke))}
    />
  );
}

function ShapeBody({ shape }: { shape: ShapeObject }) {
  const common = {
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    fill: shape.fill ?? undefined,
    lineJoin: 'round' as const,
    lineCap: 'round' as const,
    listening: false,
    perfectDrawEnabled: false,
  };
  const { width: w, height: h } = shape;
  switch (shape.shape) {
    case 'rectangle':
      return <Rect {...common} width={w} height={h} cornerRadius={Math.min(8, Math.abs(w) / 6, Math.abs(h) / 6)} />;
    case 'ellipse':
      return <Ellipse {...common} x={w / 2} y={h / 2} radiusX={Math.abs(w / 2)} radiusY={Math.abs(h / 2)} />;
    case 'triangle':
      return <Line {...common} closed points={[w / 2, 0, w, h, 0, h]} />;
    case 'diamond':
      return <Line {...common} closed points={[w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]} />;
    case 'line':
      return <Line {...common} fill={undefined} points={[0, 0, w, h]} />;
    case 'arrow': {
      const head = Math.max(10, shape.strokeWidth * 3.2);
      return <Arrow {...common} fill={shape.stroke} points={[0, 0, w, h]} pointerLength={head} pointerWidth={head} />;
    }
  }
}

function TextBody({ text, fontFamily }: { text: TextObject; fontFamily: string }) {
  return (
    <Text
      text={text.text}
      fontSize={text.fontSize}
      fontFamily={fontFamily}
      fill={text.color}
      lineHeight={TEXT_LINE_HEIGHT}
      width={text.width ?? undefined}
      wrap={text.width === null ? 'none' : 'word'}
      listening={false}
      perfectDrawEnabled={false}
    />
  );
}

function ObjectNode({ object, preview, byId, fonts }: Props) {
  if (object.type === 'flowEdge' || object.type === 'dsEdge') {
    return <EdgeBody edge={object} byId={byId ?? new Map()} fonts={fonts} />;
  }
  const a = preview;
  const x = a ? object.x * a.sx + a.tx : object.x;
  const y = a ? object.y * a.sy + a.ty : object.y;

  let body: React.ReactNode;
  switch (object.type) {
    case 'stroke':
      body = <StrokeShape stroke={object} />;
      break;
    case 'shape':
      body = <ShapeBody shape={object} />;
      break;
    case 'text':
      body = <TextBody text={object} fontFamily={fonts.sans} />;
      break;
    case 'code':
      body = <CodeBody code={object} fonts={fonts} />;
      break;
    case 'dsNode':
      body = <DsBody node={object} fonts={fonts} />;
      break;
    case 'flowNode':
      body = <FlowBody node={object} fonts={fonts} />;
      break;
    default:
      // Equations are Person B's (task B5.1); until then they show as a placeholder.
      return (
        <Group x={x - object.x} y={y - object.y}>
          <PlaceholderNode object={object} />
        </Group>
      );
  }
  return (
    <Group
      x={x}
      y={y}
      scaleX={a?.sx ?? 1}
      scaleY={a?.sy ?? 1}
      rotation={object.rotation}
      opacity={object.type === 'shape' ? object.opacity : 1}
      listening={false}
    >
      {body}
    </Group>
  );
}

export default memo(ObjectNode);
