import type { ConnectorRoute } from './connector.js';
import type { Point } from './types.js';

/** Where a connector label sits: near the start, in the middle or near the end. */
export type LabelSlot = 'start' | 'middle' | 'end';

/** Distance of the end labels from their end, along the route. */
export const LABEL_END_DISTANCE = 22;
/** Sideways offset of the end labels, so they sit beside the line (above a left-to-right line). */
export const LABEL_SIDE_OFFSET = 12;

const EPSILON = 1e-9;

/** The route as a polyline; a cubic bezier (start, two control points, end) is sampled. */
export function flattenRoute(route: ConnectorRoute, bezierSegments = 24): Point[] {
  const p = route.points;
  if (!route.bezier || p.length < 8) {
    const points: Point[] = [];
    for (let i = 0; i + 1 < p.length; i += 2) points.push({ x: p[i]!, y: p[i + 1]! });
    return points;
  }
  const [x0, y0, x1, y1, x2, y2, x3, y3] = p as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const points: Point[] = [];
  for (let i = 0; i <= bezierSegments; i++) {
    const t = i / bezierSegments;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    points.push({ x: a * x0 + b * x1 + c * x2 + d * x3, y: a * y0 + b * y1 + c * y2 + d * y3 });
  }
  return points;
}

function segmentLength(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function polylineLength(points: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += segmentLength(points[i - 1]!, points[i]!);
  return length;
}

/** Point at `distance` along the polyline (clamped) and the unit direction of the segment it lies on. */
export function pointAtDistance(
  points: readonly Point[],
  distance: number,
): { point: Point; direction: Point } {
  const first = points[0] ?? { x: 0, y: 0 };
  let remaining = Math.max(0, distance);
  let last: { point: Point; direction: Point } = { point: first, direction: { x: 1, y: 0 } };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = segmentLength(a, b);
    if (length < EPSILON) continue;
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    if (remaining <= length) {
      const t = remaining / length;
      return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, direction };
    }
    remaining -= length;
    last = { point: b, direction };
  }
  return last;
}

/** Unit vector pointing out of the line at one end (away from the rest of the route). */
export function outwardDirection(points: readonly Point[], end: 'start' | 'end'): Point {
  const ordered = end === 'end' ? points : [...points].reverse();
  const tip = ordered[ordered.length - 1];
  if (tip) {
    for (let i = ordered.length - 2; i >= 0; i--) {
      const from = ordered[i]!;
      const length = segmentLength(from, tip);
      if (length >= EPSILON) return { x: (tip.x - from.x) / length, y: (tip.y - from.y) / length };
    }
  }
  return end === 'end' ? { x: 1, y: 0 } : { x: -1, y: 0 };
}

/** Removes `startInset` / `endInset` of length from the ends; overlapping insets collapse it to one point. */
export function trimPolyline(
  points: readonly Point[],
  startInset: number,
  endInset: number,
): Point[] {
  const length = polylineLength(points);
  const start = Math.max(0, startInset);
  const end = Math.max(0, endInset);
  if (start + end >= length) {
    const at = start + end === 0 ? length / 2 : (length * start) / (start + end);
    const { point } = pointAtDistance(points, at);
    return [point, point];
  }
  const from = start;
  const to = length - end;
  const result: Point[] = [pointAtDistance(points, from).point];
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    travelled += segmentLength(points[i - 1]!, points[i]!);
    if (travelled > from + EPSILON && travelled < to - EPSILON) result.push(points[i]!);
  }
  result.push(pointAtDistance(points, to).point);
  return result;
}

/** World position of a label: the middle sits on the line, end labels beside it near their end. */
export function labelPosition(points: readonly Point[], slot: LabelSlot): Point {
  const length = polylineLength(points);
  if (slot === 'middle') return pointAtDistance(points, length / 2).point;
  const along = Math.min(LABEL_END_DISTANCE, length / 2);
  const { point, direction } = pointAtDistance(points, slot === 'start' ? along : length - along);
  return {
    x: point.x + direction.y * LABEL_SIDE_OFFSET,
    y: point.y - direction.x * LABEL_SIDE_OFFSET,
  };
}

/** Distance along the polyline of the point on it closest to `point`. */
function projectedDistance(points: readonly Point[], point: Point): number {
  let best = Infinity;
  let bestAlong = 0;
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = segmentLength(a, b);
    const t =
      length < EPSILON
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length ** 2,
            ),
          );
    const distance = Math.hypot(a.x + (b.x - a.x) * t - point.x, a.y + (b.y - a.y) * t - point.y);
    if (distance < best) {
      best = distance;
      bestAlong = travelled + length * t;
    }
    travelled += length;
  }
  return bestAlong;
}

/** Label slot for a point near the connector: first third → start, last third → end, otherwise middle. */
export function nearestLabelSlot(points: readonly Point[], point: Point): LabelSlot {
  const length = polylineLength(points);
  if (length < EPSILON) return 'middle';
  const along = projectedDistance(points, point);
  if (along < length / 3) return 'start';
  if (along > (2 * length) / 3) return 'end';
  return 'middle';
}
