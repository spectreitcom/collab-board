import type { Box, Point, Rect } from './types.js';

const DEG_TO_RAD = Math.PI / 180;

/** Rotates `point` around `origin` by `degrees` (clockwise on screen). */
export function rotatePoint(point: Point, origin: Point, degrees: number): Point {
  if (degrees === 0) return point;
  const rad = degrees * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos };
}

/** Maps any angle into [0, 360). */
export function normalizeRotation(degrees: number): number {
  const normalized = ((degrees % 360) + 360) % 360;
  return normalized === 0 ? 0 : normalized;
}

/** World-space corners: top-left, top-right, bottom-right, bottom-left. */
export function boxCorners(box: Box): [Point, Point, Point, Point] {
  const origin = { x: box.x, y: box.y };
  return [
    origin,
    rotatePoint({ x: box.x + box.width, y: box.y }, origin, box.rotation),
    rotatePoint({ x: box.x + box.width, y: box.y + box.height }, origin, box.rotation),
    rotatePoint({ x: box.x, y: box.y + box.height }, origin, box.rotation),
  ];
}

export function boxCenter(box: Box): Point {
  return rotatePoint(
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { x: box.x, y: box.y },
    box.rotation,
  );
}

/** Axis-aligned bounding rectangle of a (possibly rotated) box. */
export function boundingRect(box: Box): Rect {
  const { x, y, width, height, rotation } = box;
  if (rotation % 360 === 0) return { x, y, width, height };
  // The corners as `boxCorners` computes them, without the intermediate arrays (hot path: culling, marquee).
  const rad = rotation * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x + width - x;
  const dy = y + height - y;
  const x1 = x + dx * cos;
  const y1 = y + dx * sin;
  const x2 = x + dx * cos - dy * sin;
  const y2 = y + dx * sin + dy * cos;
  const x3 = x - dy * sin;
  const y3 = y + dy * cos;
  const minX = Math.min(x, x1, x2, x3);
  const minY = Math.min(y, y1, y2, y3);
  return {
    x: minX,
    y: minY,
    width: Math.max(x, x1, x2, x3) - minX,
    height: Math.max(y, y1, y2, y3) - minY,
  };
}

/**
 * `rectsIntersect(rect, boundingRect(box))` without allocating for unrotated boxes (hot path: culling, marquee).
 * @internal
 */
export function boxBoundsIntersect(rect: Rect, box: Box): boolean {
  if (box.rotation % 360 !== 0) return rectsIntersect(rect, boundingRect(box));
  return (
    rect.x <= box.x + box.width &&
    box.x <= rect.x + rect.width &&
    rect.y <= box.y + box.height &&
    box.y <= rect.y + rect.height
  );
}

/**
 * `rectContainsRect(rect, boundingRect(box))` without allocating for unrotated boxes.
 * @internal
 */
export function boxBoundsInside(rect: Rect, box: Box): boolean {
  if (box.rotation % 360 !== 0) return rectContainsRect(rect, boundingRect(box));
  return (
    box.x >= rect.x &&
    box.y >= rect.y &&
    box.x + box.width <= rect.x + rect.width &&
    box.y + box.height <= rect.y + rect.height
  );
}

/** Converts a world point into the box's local (unrotated) coordinates, relative to its top-left corner. */
export function toLocal(point: Point, box: Box): Point {
  const unrotated = rotatePoint(point, { x: box.x, y: box.y }, -box.rotation);
  return { x: unrotated.x - box.x, y: unrotated.y - box.y };
}

/** Normalized rectangle spanned by two points (e.g. a drag from `a` to `b`). */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function unionRects(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Inclusive: touching edges intersect. */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

export function rectContainsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

export function rectContainsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export function expandRect(rect: Rect, margin: number): Rect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    width: rect.width + margin * 2,
    height: rect.height + margin * 2,
  };
}
