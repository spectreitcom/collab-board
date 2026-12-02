import { rotatePoint } from './geometry.js';
import type { Box, Point, Rect } from './types.js';

export type AnchorSide = 'top' | 'right' | 'bottom' | 'left';
export type Anchor = AnchorSide | 'auto';

const SIDES: AnchorSide[] = ['top', 'right', 'bottom', 'left'];

/** World position of the midpoint of a box side (rotation-aware). */
export function anchorPoint(box: Box, side: AnchorSide): Point {
  const local: Record<AnchorSide, Point> = {
    top: { x: box.width / 2, y: 0 },
    right: { x: box.width, y: box.height / 2 },
    bottom: { x: box.width / 2, y: box.height },
    left: { x: 0, y: box.height / 2 },
  };
  const p = local[side];
  return rotatePoint({ x: box.x + p.x, y: box.y + p.y }, { x: box.x, y: box.y }, box.rotation);
}

export interface ConnectorEnd {
  /** Attached element box, or null for a free end. */
  box: Box | null;
  anchor: Anchor;
  /** Position of a free end. */
  point: Point;
}

function candidates(end: ConnectorEnd): Point[] {
  if (!end.box) return [end.point];
  const sides = end.anchor === 'auto' ? SIDES : [end.anchor];
  return sides.map((side) => anchorPoint(end.box!, side));
}

/** Straight connector geometry: `auto` anchors pick the closest pair of side midpoints. */
export function resolveConnector(
  source: ConnectorEnd,
  target: ConnectorEnd,
): { start: Point; end: Point } {
  let best = { start: source.point, end: target.point };
  let bestDistance = Infinity;
  for (const start of candidates(source)) {
    for (const end of candidates(target)) {
      const distance = Math.hypot(end.x - start.x, end.y - start.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { start, end };
      }
    }
  }
  return best;
}

/** Bounding box of a connector, at least one unit wide and high (contracts require positive sizes). */
export function connectorBounds(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.max(1, Math.abs(end.x - start.x)),
    height: Math.max(1, Math.abs(end.y - start.y)),
  };
}
