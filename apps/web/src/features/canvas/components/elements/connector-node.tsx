import type { CanvasElement } from '@board/contracts';
import { type ConnectorRoute, flattenRoute, nearestLabelSlot } from '@board/canvas-engine';
import type Konva from 'konva';
import { memo } from 'react';
import { Shape } from 'react-konva';

import { connectorGeometry } from '../../model/connectors';
import { startConnectorLabelEditing } from '../../model/editor-commands';
import { useCanvasStore } from '../../stores';
import {
  connectorDrawStyle,
  connectorScene,
  drawConnector,
  labelBoxes,
  labelFont,
  labelSlotAt,
} from './connector-drawing';

/** The route currently on the node: drags update `points`/`bezier` imperatively (see `element-drag.ts`). */
function routeOf(shape: Konva.Shape): ConnectorRoute {
  return {
    points: (shape.getAttr('points') as number[] | undefined) ?? [],
    bezier: shape.getAttr('bezier') === true,
  };
}

/**
 * Connector (straight, orthogonal or curved) with notation heads and labels, drawn by one custom shape. Its end
 * positions are kept in sync with the connected elements by the canvas store (and its route is moved imperatively
 * while those elements are dragged).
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
  const style = connectorDrawStyle(element);
  return (
    <Shape
      id={id}
      name="element"
      points={route.points}
      bezier={route.bezier}
      sceneFunc={(context, shape) => {
        drawConnector(context, connectorScene(routeOf(shape), style), style);
      }}
      hitFunc={(context, shape) => {
        const points = flattenRoute(routeOf(shape));
        context.beginPath();
        points.forEach((point, i) =>
          i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y),
        );
        context.strokeShape(shape);
        // Labels sit beside or across the line: their boxes are clickable too.
        context.setAttr('font', labelFont(style.strokeWidth));
        const scene = connectorScene(routeOf(shape), style);
        for (const { rect } of labelBoxes(
          scene,
          style.strokeWidth,
          (text) => context.measureText(text).width,
        )) {
          context.beginPath();
          context.rect(rect.x, rect.y, rect.width, rect.height);
          context.fillShape(shape);
        }
      }}
      onDblClick={(event) => {
        const shape = event.target as Konva.Shape;
        // The shape has no transform of its own: pointer relative to it is in world coordinates.
        const pointer = shape.getRelativePointerPosition();
        if (!pointer) return;
        const route = routeOf(shape);
        startConnectorLabelEditing(
          id,
          labelSlotAt(route, style, pointer) ?? nearestLabelSlot(flattenRoute(route), pointer),
        );
      }}
      stroke={p.strokeColor}
      strokeWidth={p.strokeWidth}
      hitStrokeWidth={Math.max(16, p.strokeWidth + 10)}
      lineCap="round"
      lineJoin="round"
      opacity={element.opacity}
      visible={element.visible}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
    />
  );
});
