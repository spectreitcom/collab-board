import type { ConnectorElement } from '@board/contracts';
import { memo } from 'react';
import { Arrow } from 'react-konva';

import { useCanvasStore } from '../../stores';

function dashOf(style: ConnectorElement['properties']['strokeStyle'], width: number) {
  if (style === 'dashed') return [width * 4, width * 2.5];
  if (style === 'dotted') return [0.1, width * 2.5];
  return undefined;
}

/**
 * Straight connector. Its end positions are kept in sync with the connected elements by the canvas store (and moved
 * imperatively while those elements are dragged).
 */
export const ConnectorNode = memo(function ConnectorNode({ id }: { id: string }) {
  const element = useCanvasStore((s) => s.elements[id]);
  if (element?.type !== 'CONNECTOR') return null;
  const p = element.properties;
  const head = 6 + p.strokeWidth * 2;

  return (
    <Arrow
      id={id}
      name="element"
      points={[p.source.x, p.source.y, p.target.x, p.target.y]}
      stroke={p.strokeColor}
      fill={p.strokeColor}
      strokeWidth={p.strokeWidth}
      pointerAtBeginning={p.startArrowhead === 'arrow'}
      pointerAtEnding={p.endArrowhead === 'arrow'}
      pointerLength={head}
      pointerWidth={head}
      dash={dashOf(p.strokeStyle, p.strokeWidth)}
      lineCap="round"
      lineJoin="round"
      hitStrokeWidth={Math.max(16, p.strokeWidth + 10)}
      opacity={element.opacity}
      visible={element.visible}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
    />
  );
});
