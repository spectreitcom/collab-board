import type { ControlOffset, MapPoint, Rect } from '@board/mindmap-engine';

/** The two control offsets of a relationship: the first from its source end, the second from its target end. */
export type Controls = readonly [ControlOffset, ControlOffset];

/** Which control handle: 0 next to the source end, 1 next to the target end. */
export type HandleIndex = 0 | 1;

/** How far a new relationship bows out, as a share of the distance between the two topics. */
const BOW = 0.25;
/** Bow of a relationship between topics with the same centre. */
const MIN_BOW = 40;

const centreOf = (rect: Rect): MapPoint => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/**
 * Controls of a new relationship between the boxes `from` and `to`: a third of the way towards the other end, pushed
 * sideways (to the left of the direction of travel), so the curve bows instead of covering the branch lines.
 */
export function defaultControls(from: Rect, to: Rect): Controls {
  const a = centreOf(from);
  const b = centreOf(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return [
      { dx: 0, dy: -MIN_BOW },
      { dx: 0, dy: -MIN_BOW },
    ];
  }
  // Unit normal to the left of a → b (y grows downwards: up for a left-to-right relationship).
  const nx = dy / length;
  const ny = -dx / length;
  const bow = BOW * length;
  return [
    { dx: dx / 3 + nx * bow, dy: dy / 3 + ny * bow },
    { dx: -dx / 3 + nx * bow, dy: -dy / 3 + ny * bow },
  ];
}

/** The control points of a curve `[x1, y1, c1x, c1y, c2x, c2y, x2, y2]`: where the handles are drawn. */
export function handlePoints(points: readonly number[]): [MapPoint, MapPoint] {
  return [
    { x: points[2]!, y: points[3]! },
    { x: points[4]!, y: points[5]! },
  ];
}

/** The controls with handle `index` at `point` (offset from its own end of the curve); the other one is kept. */
export function controlsWithHandle(
  points: readonly number[],
  controls: Controls,
  index: HandleIndex,
  point: MapPoint,
): Controls {
  const end = index === 0 ? { x: points[0]!, y: points[1]! } : { x: points[6]!, y: points[7]! };
  const moved = { dx: point.x - end.x, dy: point.y - end.y };
  return index === 0 ? [moved, controls[1]] : [controls[0], moved];
}

/** A curve with handle `index` moved to `point` (the preview while dragging), its label point following. */
export function withHandleAt<T extends { points: number[]; labelAt: MapPoint }>(
  curve: T,
  index: HandleIndex,
  point: MapPoint,
): T {
  const points = [...curve.points];
  points[2 + index * 2] = point.x;
  points[3 + index * 2] = point.y;
  const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = points as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  // The curve at t = 0.5, as the engine places labels.
  return {
    ...curve,
    points,
    labelAt: { x: (x1 + 3 * c1x + 3 * c2x + x2) / 8, y: (y1 + 3 * c1y + 3 * c2y + y2) / 8 },
  };
}
