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
  /**
   * Column row of an ER entity (or the height of a sequence message on a lifeline): offset from the box top (local).
   * Candidates are then the points at the row's vertical centre, at `left` / `right` (local x; default: the box
   * edges). Entities and lifelines are never rotated, so rotation is ignored for rows.
   */
  row?: { top: number; height: number; left?: number; right?: number };
}

export interface ResolvedConnector {
  start: Point;
  end: Point;
  /** Outward direction of the element side each end is attached to (unit vector), or null for free ends. */
  startDirection: Point | null;
  endDirection: Point | null;
}

function candidates(
  end: ConnectorEnd,
  forceRight = false,
): { point: Point; direction: Point | null }[] {
  if (!end.box) return [{ point: end.point, direction: null }];
  const box = end.box;
  if (end.row) {
    const y = box.y + end.row.top + end.row.height / 2;
    const left = { point: { x: box.x + (end.row.left ?? 0), y }, direction: { x: -1, y: 0 } };
    const right = {
      point: { x: box.x + (end.row.right ?? box.width), y },
      direction: { x: 1, y: 0 },
    };
    return forceRight ? [right] : [left, right];
  }
  const centre = rotatePoint(
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x, y: box.y },
    box.rotation,
  );
  const sides = end.anchor === 'auto' ? SIDES : [end.anchor];
  return sides.map((side) => {
    const point = anchorPoint(box, side);
    return { point, direction: unit({ x: point.x - centre.x, y: point.y - centre.y }) };
  });
}

function unit(v: Point): Point | null {
  const length = Math.hypot(v.x, v.y);
  return length === 0 ? null : { x: v.x / length, y: v.y / length };
}

/** A relation between two different rows of the same entity (both ends carry a row, boxes equal by value). */
export function isSelfLoop(source: ConnectorEnd, target: ConnectorEnd): boolean {
  const a = source.box;
  const b = target.box;
  return (
    !!source.row &&
    !!target.row &&
    !!a &&
    !!b &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

/** Connector end points: `auto` anchors pick the closest pair of side midpoints. Self-loops use the right side. */
export function resolveConnector(source: ConnectorEnd, target: ConnectorEnd): ResolvedConnector {
  const loop = isSelfLoop(source, target);
  let best: ResolvedConnector = {
    start: source.point,
    end: target.point,
    startDirection: null,
    endDirection: null,
  };
  let bestDistance = Infinity;
  for (const start of candidates(source, loop)) {
    for (const end of candidates(target, loop)) {
      const distance = Math.hypot(end.point.x - start.point.x, end.point.y - start.point.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {
          start: start.point,
          end: end.point,
          startDirection: start.direction,
          endDirection: end.direction,
        };
      }
    }
  }
  return best;
}

export type ConnectorRouting = 'straight' | 'orthogonal' | 'curved';

export interface ConnectorRoute {
  /** Flat `[x0, y0, x1, y1, …]` world points; for curves: start, two control points, end (cubic bezier). */
  points: number[];
  bezier: boolean;
}

/** Axis-aligned direction from `from` towards `to` (horizontal on ties). */
function towards(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx < 0 ? -1 : 1, y: 0 };
  return { x: 0, y: dy < 0 ? -1 : 1 };
}

function axisAligned(direction: Point): Point {
  if (Math.abs(direction.x) >= Math.abs(direction.y))
    return { x: Math.sign(direction.x) || 1, y: 0 };
  return { x: 0, y: Math.sign(direction.y) || 1 };
}

/** Distance (world units) an orthogonal route leaves an element before its first turn. */
export const ORTHOGONAL_MARGIN = 24;

/** Loop leaving the right side out by `ORTHOGONAL_MARGIN` with a vertical join, whatever the routing setting. */
export function selfLoopRoute(resolved: ResolvedConnector): ConnectorRoute {
  const { start, end } = resolved;
  const x = Math.max(start.x, end.x) + ORTHOGONAL_MARGIN;
  return { points: [start.x, start.y, x, start.y, x, end.y, end.x, end.y], bezier: false };
}

/**
 * Route between resolved ends (spec 10.6: straight for the MVP, orthogonal and curved in later iterations). Free ends
 * leave towards the other end.
 */
export function connectorRoute(
  resolved: ResolvedConnector,
  routing: ConnectorRouting,
): ConnectorRoute {
  const { start, end } = resolved;
  if (routing === 'straight') return { points: [start.x, start.y, end.x, end.y], bezier: false };
  const d1 = resolved.startDirection ?? towards(start, end);
  const d2 = resolved.endDirection ?? towards(end, start);
  if (routing === 'curved') {
    const reach = Math.max(40, Math.hypot(end.x - start.x, end.y - start.y) * 0.4);
    return {
      points: [
        start.x,
        start.y,
        start.x + d1.x * reach,
        start.y + d1.y * reach,
        end.x + d2.x * reach,
        end.y + d2.y * reach,
        end.x,
        end.y,
      ],
      bezier: true,
    };
  }
  const a = axisAligned(d1);
  const b = axisAligned(d2);
  const p1 = { x: start.x + a.x * ORTHOGONAL_MARGIN, y: start.y + a.y * ORTHOGONAL_MARGIN };
  const p2 = { x: end.x + b.x * ORTHOGONAL_MARGIN, y: end.y + b.y * ORTHOGONAL_MARGIN };
  const startHorizontal = a.y === 0;
  const endHorizontal = b.y === 0;
  let middle: Point[];
  if (startHorizontal && endHorizontal) {
    const x = (p1.x + p2.x) / 2;
    middle = [
      { x, y: p1.y },
      { x, y: p2.y },
    ];
  } else if (!startHorizontal && !endHorizontal) {
    const y = (p1.y + p2.y) / 2;
    middle = [
      { x: p1.x, y },
      { x: p2.x, y },
    ];
  } else if (startHorizontal) {
    middle = [{ x: p2.x, y: p1.y }];
  } else {
    middle = [{ x: p1.x, y: p2.y }];
  }
  return { points: simplifyOrthogonal([start, p1, ...middle, p2, end]), bezier: false };
}

/** Drops repeated and collinear points (keeps the ends). */
function simplifyOrthogonal(points: Point[]): number[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && Math.abs(last.x - point.x) < 1e-9 && Math.abs(last.y - point.y) < 1e-9) continue;
    const before = result[result.length - 2];
    if (before && last) {
      const collinear =
        Math.abs(
          (last.x - before.x) * (point.y - before.y) - (last.y - before.y) * (point.x - before.x),
        ) < 1e-9;
      if (collinear) result.pop();
    }
    result.push(point);
  }
  return result.flatMap((p) => [p.x, p.y]);
}

/** Bounding box of a route (control points included), at least one unit wide and high. */
export function routeBounds(points: readonly number[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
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
