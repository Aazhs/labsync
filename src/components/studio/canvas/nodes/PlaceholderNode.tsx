'use client';

import { memo } from 'react';
import { Arrow, Group, Rect, Text } from 'react-konva';
import type { CanvasObject } from '@/lib/studio/model';
import { connectorPoint, objectBounds } from '@/lib/studio/geometry';

/**
 * Stand-in for object types the canvas doesn't draw yet (equations, Person B's task B5.1).
 * It marks where the object is so saved boards stay readable in the meantime.
 */

const LABEL: Record<CanvasObject['type'], string> = {
  stroke: 'Stroke',
  shape: 'Shape',
  text: 'Text',
  code: 'Code block',
  flowNode: 'Flowchart step',
  flowEdge: 'Flowchart arrow',
  equation: 'Equation',
  dsNode: 'Data structure',
  dsEdge: 'Connector',
};

function PlaceholderNode({ object, byId }: { object: CanvasObject; byId?: Map<string, CanvasObject> }) {
  if (object.type === 'flowEdge' || object.type === 'dsEdge') {
    const a = connectorPoint(object.from, byId);
    const b = connectorPoint(object.to, byId);
    if (!a || !b) return null;
    return (
      <Arrow
        points={[a.x, a.y, b.x, b.y]}
        stroke="#9a9a94"
        fill="#9a9a94"
        strokeWidth={1.5}
        dash={[6, 4]}
        pointerLength={8}
        pointerWidth={8}
        listening={false}
      />
    );
  }
  const b = objectBounds(object, byId);
  return (
    <Group x={b.x} y={b.y} rotation={object.rotation} listening={false}>
      <Rect width={b.width} height={b.height} stroke="#b9b9b2" dash={[6, 4]} strokeWidth={1.5} cornerRadius={6} fill="rgba(36,80,214,0.03)" />
      <Text text={LABEL[object.type]} x={8} y={6} fontSize={12} fill="#7c7c83" fontFamily="IBM Plex Sans, sans-serif" />
    </Group>
  );
}

export default memo(PlaceholderNode);
