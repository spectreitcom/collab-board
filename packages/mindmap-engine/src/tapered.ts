import type { BranchConnector } from './types.js';

/** Segments a `CURVED` connector's Bézier is sampled into. */
const CURVE_SEGMENTS = 24;

/** Longest mitre at a sharp corner, in half widths (keeps spikes bounded). */
const MITRE_LIMIT = 4;

type Point = readonly [number, number];

/**
 * Closed polygon `[x, y, …]` around the connector's path whose width goes linearly (by length) from `startWidth` at
 * the parent to `endWidth` at the child — a tapered branch. One side runs forwards, the other backwards, so point `i`
 * faces point `n - 1 - i`. `CURVED` is sampled into 24 segments; `STRAIGHT` / `ELBOW` are used as polylines (corners
 * mitred). A connector without length gives `[]`.
 */
export function taperedOutline(
  connector: BranchConnector,
  startWidth: number,
  endWidth: number,
): number[] {
  const path = withoutRepeats(centreLine(connector));
  if (path.length < 2) return [];
  const lengths = [0];
  for (let i = 1; i < path.length; i += 1)
    lengths.push(
      lengths[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]),
    );
  const total = lengths.at(-1)!;
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const [x, y] = path[i]!;
    const half = (startWidth + (endWidth - startWidth) * (lengths[i]! / total)) / 2;
    const [nx, ny] = offsetDirection(path, i);
    left.push(x + nx * half, y + ny * half);
    right.push(x - nx * half, y - ny * half);
  }
  const outline = left;
  for (let i = right.length - 2; i >= 0; i -= 2) outline.push(right[i]!, right[i + 1]!);
  return outline;
}

function centreLine({ points, lineStyle }: BranchConnector): Point[] {
  if (lineStyle === 'CURVED' && points.length === 8) {
    const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = points as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const result: Point[] = [];
    for (let i = 0; i <= CURVE_SEGMENTS; i += 1) {
      const t = i / CURVE_SEGMENTS;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      result.push([a * x0 + b * c1x + c * c2x + d * x1, a * y0 + b * c1y + c * c2y + d * y1]);
    }
    return result;
  }
  const result: Point[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) result.push([points[i]!, points[i + 1]!]);
  return result;
}

function withoutRepeats(path: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of path) {
    const last = result.at(-1);
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-9) result.push(point);
  }
  return result;
}

/** Unit normal (left of the direction of travel) of the segment from `a` to `b`. */
function normal(a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  return [-dy / length, dx / length];
}

/** Direction (scaled for a mitre at corners) in which point `i` of the path is offset by half the width. */
function offsetDirection(path: readonly Point[], i: number): Point {
  if (i === 0) return normal(path[0]!, path[1]!);
  if (i === path.length - 1) return normal(path[i - 1]!, path[i]!);
  const before = normal(path[i - 1]!, path[i]!);
  const after = normal(path[i]!, path[i + 1]!);
  const sx = before[0] + after[0];
  const sy = before[1] + after[1];
  const length = Math.hypot(sx, sy);
  // A full turn back: no bisector, use the incoming normal.
  if (length < 1e-9) return before;
  const bisector: Point = [sx / length, sy / length];
  // Mitre: the offset along the bisector that keeps both sides parallel to their segments.
  const cos = bisector[0] * before[0] + bisector[1] * before[1];
  const scale = Math.min(1 / cos, MITRE_LIMIT);
  return [bisector[0] * scale, bisector[1] * scale];
}
