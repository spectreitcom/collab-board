import type {
  Arrowhead,
  CanvasElement,
  ConnectorElement,
  ConnectorEndpoint,
} from '@board/contracts';
import {
  type Box,
  type ConnectorEnd,
  type ConnectorRoute,
  connectorRoute,
  entityLayout,
  isSelfLoop,
  type Point,
  type Rect,
  resolveConnector,
  routeBounds,
  selfLoopRoute,
} from '@board/canvas-engine';

import { toBox } from './element-model';
import { messageRow } from './lifeline-layout';

export interface ConnectorGeometry {
  start: Point;
  end: Point;
  /** The drawn path (straight, orthogonal or curved, spec 10.6). */
  route: ConnectorRoute;
  bounds: Rect;
}

/** Live positions of elements being dragged (their store position is updated only on drag end). */
export type PositionOverrides = ReadonlyMap<string, Point>;

/** An endpoint resolved for the engine: its element's live box and, for a column end, the column's row. */
export function endOf(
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
  const end: ConnectorEnd = {
    box,
    anchor: endpoint.anchor,
    point: { x: endpoint.x, y: endpoint.y },
  };
  // A column end leaves its row; an unknown (deleted) column falls back to the box sides.
  if (element.type === 'ENTITY' && endpoint.columnId !== undefined) {
    const index = element.properties.columns.findIndex((c) => c.id === endpoint.columnId);
    if (index >= 0) {
      const layout = entityLayout(element.properties.fontSize);
      end.row = { top: layout.headerHeight + index * layout.rowHeight, height: layout.rowHeight };
    }
  }
  // A sequence message leaves the lifeline at its height: on the line, or on the edge of an activation bar.
  if (element.type === 'LIFELINE' && endpoint.lifelineY !== undefined) {
    end.row = messageRow(element, endpoint.lifelineY);
  }
  return end;
}

/** Connector between its (attached or free) ends, following attached elements (spec 10.6). */
export function connectorGeometry(
  connector: ConnectorElement,
  elements: Readonly<Record<string, CanvasElement>>,
  overrides?: PositionOverrides,
): ConnectorGeometry {
  const { source, target } = connector.properties;
  const sourceEnd = endOf(source, elements, overrides);
  const targetEnd = endOf(target, elements, overrides);
  const resolved = resolveConnector(sourceEnd, targetEnd);
  // Two different rows of one entity, or a self-message: a loop on the right side, whatever the routing setting.
  const loop =
    source.elementId === target.elementId &&
    (source.columnId !== target.columnId || source.lifelineY !== target.lifelineY) &&
    isSelfLoop(sourceEnd, targetEnd);
  const route = loop
    ? selfLoopRoute(resolved)
    : connectorRoute(resolved, connector.properties.routing);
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

/** Self-messages closer than this (world units) are not created: the loop would be unreadable. */
export const SELF_MESSAGE_MIN_HEIGHT = 8;

/**
 * Whether two endpoints may form a connector: different elements (or a free end), two different columns of one
 * entity (a self-relation), or two heights of one lifeline at least `SELF_MESSAGE_MIN_HEIGHT` apart (a self-message).
 */
export function canConnect(
  source: ConnectorEndpoint,
  target: ConnectorEndpoint,
  elements: Readonly<Record<string, CanvasElement>>,
): boolean {
  if (source.elementId === null || source.elementId !== target.elementId) return true;
  const type = elements[source.elementId]?.type;
  if (type === 'LIFELINE') {
    return (
      source.lifelineY !== undefined &&
      target.lifelineY !== undefined &&
      Math.abs(source.lifelineY - target.lifelineY) >= SELF_MESSAGE_MIN_HEIGHT
    );
  }
  return (
    type === 'ENTITY' &&
    source.columnId !== undefined &&
    target.columnId !== undefined &&
    source.columnId !== target.columnId
  );
}

/**
 * Heads for a relation drawn with both ends on entity columns: `er-many` on the FK end (the source end when neither
 * or both are FK), `er-only-one` on the other. Null when an end is not on an existing column.
 */
export function defaultErHeads(
  source: ConnectorEndpoint,
  target: ConnectorEndpoint,
  elements: Readonly<Record<string, CanvasElement>>,
): { startArrowhead: Arrowhead; endArrowhead: Arrowhead } | null {
  const columnOf = (endpoint: ConnectorEndpoint) => {
    const element = endpoint.elementId ? elements[endpoint.elementId] : undefined;
    if (element?.type !== 'ENTITY' || endpoint.columnId === undefined) return undefined;
    return element.properties.columns.find((c) => c.id === endpoint.columnId);
  };
  const from = columnOf(source);
  const to = columnOf(target);
  if (!from || !to) return null;
  const manyAtTarget = to.fk && !from.fk;
  return manyAtTarget
    ? { startArrowhead: 'er-only-one', endArrowhead: 'er-many' }
    : { startArrowhead: 'er-many', endArrowhead: 'er-only-one' };
}
