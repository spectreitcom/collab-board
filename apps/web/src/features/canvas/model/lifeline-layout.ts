import {
  ACTIVATION_MIN_HEIGHT,
  type Arrowhead,
  type BorderStyle,
  type CanvasElement,
  type ConnectorEndpoint,
  type LifelineElement,
} from '@board/contracts';
import {
  activationAt,
  lifelineAnchorY,
  lifelineLayout,
  type LifelineLayout,
  lifelineRow,
  type Point,
  type Rect,
} from '@board/canvas-engine';

import { useCanvasStore } from '../stores';

export function layoutOf(element: LifelineElement): LifelineLayout {
  return lifelineLayout(element.properties.fontSize, element.properties.kind);
}

/** The head, a local height on the line, or null when `point` is outside the lifeline. */
export function lifelinePartAt(
  element: LifelineElement,
  point: Point,
): 'head' | { y: number } | null {
  const x = point.x - element.x;
  const y = point.y - element.y;
  if (x < 0 || x > element.width || y < 0 || y > element.height) return null;
  return y < layoutOf(element).headHeight ? 'head' : { y };
}

/** Local message height for the world y `worldY` on this lifeline, kept on the line (below the head). */
export function messageY(element: LifelineElement, worldY: number): number {
  return lifelineAnchorY(element.height, layoutOf(element), worldY - element.y);
}

/** Local height on the line under `point` on the canvas element `elementId`; null on its head or another type. */
export function lifelineYAt(elementId: string, point: Point): number | null {
  const element = useCanvasStore.getState().elements[elementId];
  if (element?.type !== 'LIFELINE') return null;
  const part = lifelinePartAt(element, point);
  return part && part !== 'head' ? messageY(element, point.y) : null;
}

/** The connector row for a message end at `lifelineY` (clamped to the line; on a bar's edge inside a bar). */
export function messageRow(element: LifelineElement, lifelineY: number) {
  const y = lifelineAnchorY(element.height, layoutOf(element), lifelineY);
  return lifelineRow(
    element.width,
    y,
    activationAt(element.properties.activations, y) !== undefined,
  );
}

/** World rectangle of the name: the head box, or the line under the actor figure. */
export function lifelineNameRect(element: LifelineElement): Rect {
  const layout = layoutOf(element);
  return {
    x: element.x,
    y: element.y + layout.figureHeight,
    width: element.width,
    height: layout.headHeight - layout.figureHeight,
  };
}

/** Height of a bar added with a double-click or from the panel. */
export const NEW_ACTIVATION_HEIGHT = 60;

/**
 * A new activation bar centred on local height `y`, kept on the line (below the head, above the bottom); null when
 * the line is too short for the smallest bar.
 */
export function activationAround(
  element: LifelineElement,
  y: number,
  id: string,
): { id: string; top: number; height: number } | null {
  const head = layoutOf(element).headHeight;
  const room = element.height - head;
  if (room < ACTIVATION_MIN_HEIGHT) return null;
  const height = Math.min(NEW_ACTIVATION_HEIGHT, room);
  const top = Math.min(Math.max(y - height / 2, head), element.height - height);
  return { id, top, height };
}

/** UML message kinds, expressed through the connector's end arrowhead and line style. */
export type MessageKind = 'synchronous' | 'asynchronous' | 'reply';

export const MESSAGE_KIND_STYLE: Readonly<
  Record<MessageKind, { endArrowhead: Arrowhead; strokeStyle: BorderStyle }>
> = {
  synchronous: { endArrowhead: 'arrow', strokeStyle: 'solid' },
  asynchronous: { endArrowhead: 'open-arrow', strokeStyle: 'solid' },
  reply: { endArrowhead: 'open-arrow', strokeStyle: 'dashed' },
};

/** The message kind a connector's style matches, or null when it matches none. */
export function messageKindOf(properties: {
  endArrowhead: Arrowhead;
  strokeStyle: BorderStyle;
}): MessageKind | null {
  for (const [kind, style] of Object.entries(MESSAGE_KIND_STYLE) as [
    MessageKind,
    (typeof MESSAGE_KIND_STYLE)[MessageKind],
  ][]) {
    if (
      style.endArrowhead === properties.endArrowhead &&
      style.strokeStyle === properties.strokeStyle
    )
      return kind;
  }
  return null;
}

/** Whether a connector endpoint is attached to a lifeline (it is then a sequence message). */
export function isOnLifeline(
  endpoint: ConnectorEndpoint,
  elements: Readonly<Record<string, CanvasElement>>,
): boolean {
  return endpoint.elementId !== null && elements[endpoint.elementId]?.type === 'LIFELINE';
}
