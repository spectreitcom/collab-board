import type { CanvasElement, ConnectorElement, ConnectorEndpoint } from '@board/contracts';
import {
  type Box,
  type ConnectorEnd,
  type ConnectorRoute,
  connectorRoute,
  type Point,
  type Rect,
  resolveConnector,
  routeBounds,
} from '@board/canvas-engine';

import { toBox } from './element-model';

export interface ConnectorGeometry {
  start: Point;
  end: Point;
  /** The drawn path (straight, orthogonal or curved, spec 10.6). */
  route: ConnectorRoute;
  bounds: Rect;
}

/** Live positions of elements being dragged (their store position is updated only on drag end). */
export type PositionOverrides = ReadonlyMap<string, Point>;

function endOf(
  endpoint: ConnectorEndpoint,
  elements: Readonly<Record<string, CanvasElement>>,
  overrides?: PositionOverrides,
): ConnectorEnd {
  const element = endpoint.elementId ? elements[endpoint.elementId] : undefined;
  // Connectors never attach to connectors; a missing element leaves the end at its last position.
  if (!element || element.type === 'CONNECTOR') {
    return { box: null, anchor: endpoint.anchor, point: { x: endpoint.x, y: endpoint.y } };
  }
  const position = overrides?.get(element.id);
  const box: Box = position ? { ...toBox(element), ...position } : toBox(element);
  return { box, anchor: endpoint.anchor, point: { x: endpoint.x, y: endpoint.y } };
}

/** Connector between its (attached or free) ends, following attached elements (spec 10.6). */
export function connectorGeometry(
  connector: ConnectorElement,
  elements: Readonly<Record<string, CanvasElement>>,
  overrides?: PositionOverrides,
): ConnectorGeometry {
  const resolved = resolveConnector(
    endOf(connector.properties.source, elements, overrides),
    endOf(connector.properties.target, elements, overrides),
  );
  const route = connectorRoute(resolved, connector.properties.routing);
  return { start: resolved.start, end: resolved.end, route, bounds: routeBounds(route.points) };
}

export function isAttachedTo(connector: ConnectorElement, ids: ReadonlySet<string>): boolean {
  const { source, target } = connector.properties;
  return (
    (source.elementId !== null && ids.has(source.elementId)) ||
    (target.elementId !== null && ids.has(target.elementId))
  );
}

/** Elements a connector end may attach to (not connectors, nor groups — their members are). */
export function canAttach(element: CanvasElement | undefined): element is CanvasElement {
  return (
    element !== undefined &&
    element.type !== 'CONNECTOR' &&
    element.type !== 'GROUP' &&
    element.visible
  );
}
