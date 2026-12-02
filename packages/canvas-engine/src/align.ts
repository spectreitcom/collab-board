import type { Point, Rect } from './types.js';

/*
 * Alignment and distribution of selected items (spec 10.10 AlignElementsCommand / DistributeElementsCommand). Items
 * are axis-aligned bounding rectangles; the result is the translation of each item.
 */

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

export interface Placed {
  readonly id: string;
  readonly rect: Rect;
}

/** Aligns items to the selection bounds; returns non-zero translations only. Needs at least two items. */
export function alignRects(items: readonly Placed[], mode: AlignMode): Map<string, Point> {
  const moves = new Map<string, Point>();
  if (items.length < 2) return moves;
  const left = Math.min(...items.map((i) => i.rect.x));
  const top = Math.min(...items.map((i) => i.rect.y));
  const right = Math.max(...items.map((i) => i.rect.x + i.rect.width));
  const bottom = Math.max(...items.map((i) => i.rect.y + i.rect.height));
  for (const { id, rect } of items) {
    let dx = 0;
    let dy = 0;
    switch (mode) {
      case 'left':
        dx = left - rect.x;
        break;
      case 'center':
        dx = (left + right) / 2 - (rect.x + rect.width / 2);
        break;
      case 'right':
        dx = right - (rect.x + rect.width);
        break;
      case 'top':
        dy = top - rect.y;
        break;
      case 'middle':
        dy = (top + bottom) / 2 - (rect.y + rect.height / 2);
        break;
      case 'bottom':
        dy = bottom - (rect.y + rect.height);
        break;
    }
    if (dx !== 0 || dy !== 0) moves.set(id, { x: dx, y: dy });
  }
  return moves;
}

/**
 * Equal gaps between items along an axis; the first and last item (by position) stay where they are. Needs at least
 * three items. Items larger than the available space overlap evenly (negative gaps).
 */
export function distributeRects(
  items: readonly Placed[],
  axis: DistributeAxis,
): Map<string, Point> {
  const moves = new Map<string, Point>();
  if (items.length < 3) return moves;
  const start = (r: Rect) => (axis === 'horizontal' ? r.x : r.y);
  const size = (r: Rect) => (axis === 'horizontal' ? r.width : r.height);
  const sorted = [...items].sort(
    (a, b) => start(a.rect) - start(b.rect) || a.id.localeCompare(b.id),
  );
  const first = sorted[0]!.rect;
  const last = sorted[sorted.length - 1]!.rect;
  const span = start(last) + size(last) - start(first);
  const total = sorted.reduce((sum, item) => sum + size(item.rect), 0);
  const gap = (span - total) / (sorted.length - 1);
  let cursor = start(first);
  for (const { id, rect } of sorted) {
    const delta = cursor - start(rect);
    cursor += size(rect) + gap;
    if (Math.abs(delta) < 1e-9) continue;
    moves.set(id, axis === 'horizontal' ? { x: delta, y: 0 } : { x: 0, y: delta });
  }
  return moves;
}
