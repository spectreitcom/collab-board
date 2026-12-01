import { boundingRect, rectContainsRect, rectsIntersect, toLocal } from './geometry.js';
import type { Box, HitShape, HitTarget, Point, Rect } from './types.js';

/**
 * Whether a world point lies on the shape inscribed in `box` (edges inclusive). `tolerance` (world units) grows
 * the shape on every side, e.g. to make thin shapes easier to hit.
 */
export function hitTestBox(
  point: Point,
  box: Box,
  shape: HitShape = 'rect',
  tolerance = 0,
): boolean {
  const local = toLocal(point, box);
  const x = local.x + tolerance;
  const y = local.y + tolerance;
  const w = box.width + tolerance * 2;
  const h = box.height + tolerance * 2;
  if (x < 0 || y < 0 || x > w || y > h) return false;
  const hw = w / 2;
  const hh = h / 2;
  switch (shape) {
    case 'rect':
      return true;
    case 'ellipse':
      if (hw === 0 || hh === 0) return false;
      return ((x - hw) / hw) ** 2 + ((y - hh) / hh) ** 2 <= 1;
    case 'diamond':
      if (hw === 0 || hh === 0) return false;
      return Math.abs(x - hw) / hw + Math.abs(y - hh) / hh <= 1;
    case 'triangle':
      // Apex at the top centre, base along the bottom edge.
      return h > 0 && Math.abs(x - hw) <= hw * (y / h);
  }
}

/** Top-most target under the point. `targets` are ordered bottom to top (render order). */
export function topmostHit(
  point: Point,
  targets: readonly HitTarget[],
  tolerance = 0,
): string | null {
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]!;
    if (hitTestBox(point, target.box, target.shape, tolerance)) return target.id;
  }
  return null;
}

/** Marquee selection: ids whose bounding rectangles intersect (default) or lie inside `rect`. */
export function idsInRect(
  rect: Rect,
  targets: readonly HitTarget[],
  mode: 'intersect' | 'contain' = 'intersect',
): string[] {
  const test = mode === 'contain' ? rectContainsRect : rectsIntersect;
  return targets.filter((t) => test(rect, boundingRect(t.box))).map((t) => t.id);
}
