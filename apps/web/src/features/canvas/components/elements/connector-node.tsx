import type { CanvasElement, ConnectorElement } from '@board/contracts';
import { memo } from 'react';
import { Arrow } from 'react-konva';

import { connectorGeometry } from '../../model/connectors';
import { useCanvasStore } from '../../stores';

function dashOf(style: ConnectorElement['properties']['strokeStyle'], width: number) {
  if (style === 'dashed') return [width * 4, width * 2.5];
  if (style === 'dotted') return [0.1, width * 2.5];
  return undefined;
}

/**
 * Connector (straight, orthogonal or curved). Its end positions are kept in sync with the connected elements by the
 * canvas store (and its route is moved imperatively while those elements are dragged).
 */
export const ConnectorNode = memo(function ConnectorNode({ id }: { id: string }) {
  const element = useCanvasStore((s) => s.elements[id]);
  // The attached elements decide which way the route leaves each end.
  const sourceId = element?.type === 'CONNECTOR' ? element.properties.source.elementId : null;
  const targetId = element?.type === 'CONNECTOR' ? element.properties.target.elementId : null;
  const source = useCanvasStore((s) => (sourceId ? s.elements[sourceId] : undefined));
  const target = useCanvasStore((s) => (targetId ? s.elements[targetId] : undefined));
  if (element?.type !== 'CONNECTOR') return null;
  const p = element.properties;
  const attached: Record<string, CanvasElement> = {};
  if (source) attached[source.id] = source;
  if (target) attached[target.id] = target;
  const { route } = connectorGeometry(element, attached);
  const head = 6 + p.strokeWidth * 2;

  return (
    <Arrow
      id={id}
      name="element"
      points={route.points}
      bezier={route.bezier}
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
