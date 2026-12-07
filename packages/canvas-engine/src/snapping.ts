import type { Rect } from './types.js';

/*
 * Snapping while moving (spec 23 "Snap to grid", "Snap to nearby elements", "Alignment guides"). Works on the
 * axis-aligned bounds of the moving selection: its left/centre/right edges snap to other elements' edges and centres
 * (or to grid lines), independently per axis.
 */

/** A guide line in world coordinates: vertical (`x` fixed) or horizontal (`y` fixed), spanning `from`–`to`. */
export interface SnapGuide {
  readonly orientation: 'vertical' | 'horizontal';
  /** x of a vertical guide, y of a horizontal one. */
  readonly position: number;
  readonly from: number;
  readonly to: number;
}

export interface SnapResult {
  /** Correction to add to the movement. */
  readonly dx: number;
  readonly dy: number;
  readonly guides: SnapGuide[];
}

const NO_SNAP: SnapResult = { dx: 0, dy: 0, guides: [] };

function stops(rect: Rect, axis: 'x' | 'y'): [number, number, number] {
  return axis === 'x'
    ? [rect.x, rect.x + rect.width / 2, rect.x + rect.width]
    : [rect.y, rect.y + rect.height / 2, rect.y + rect.height];
}

/*
 * The loops below read the stops of `others` in place instead of collecting them into arrays first: `snapToElements`
 * runs on every drag move. Iteration order (moving stops, then others, then their stops) decides ties, so keep it.
 */

function bestOffset(
  moving: readonly number[],
  others: readonly Rect[],
  axis: 'x' | 'y',
  threshold: number,
): number | null {
  let best: number | null = null;
  let bestAbs = Infinity;
  for (const m of moving) {
    for (const r of others) {
      const start = axis === 'x' ? r.x : r.y;
      const size = axis === 'x' ? r.width : r.height;
      for (let k = 0; k < 3; k++) {
        const t = k === 0 ? start : k === 1 ? start + size / 2 : start + size;
        const offset = t - m;
        const abs = Math.abs(offset);
        if (abs <= threshold && (best === null || abs < bestAbs)) {
          best = offset;
          bestAbs = abs;
        }
      }
    }
  }
  return best;
}

/**
 * Snaps `moving` to the edges and centres of `others` within `threshold` (world units). Guides show every alignment
 * of the snapped position, spanning the aligned rectangles.
 */
export function snapToElements(
  moving: Rect,
  others: readonly Rect[],
  threshold: number,
): SnapResult {
  if (others.length === 0) return NO_SNAP;
  const dx = bestOffset(stops(moving, 'x'), others, 'x', threshold) ?? 0;
  const dy = bestOffset(stops(moving, 'y'), others, 'y', threshold) ?? 0;
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, guides: guidesFor(snapped, others) };
}

const EPSILON = 0.01;

function alignedOn(other: Rect, axis: 'x' | 'y', position: number): boolean {
  const start = axis === 'x' ? other.x : other.y;
  const size = axis === 'x' ? other.width : other.height;
  return (
    Math.abs(start - position) < EPSILON ||
    Math.abs(start + size / 2 - position) < EPSILON ||
    Math.abs(start + size - position) < EPSILON
  );
}

function guidesFor(rect: Rect, others: readonly Rect[]): SnapGuide[] {
  const guides: SnapGuide[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const position of stops(rect, axis)) {
      // Span across the guide's axis: the moving rect plus every aligned rect.
      let from = axis === 'x' ? rect.y : rect.x;
      let to = axis === 'x' ? rect.y + rect.height : rect.x + rect.width;
      let aligned = false;
      for (const o of others) {
        if (!alignedOn(o, axis, position)) continue;
        aligned = true;
        from = Math.min(from, axis === 'x' ? o.y : o.x);
        to = Math.max(to, axis === 'x' ? o.y + o.height : o.x + o.width);
      }
      if (!aligned) continue;
      guides.push({
        orientation: axis === 'x' ? 'vertical' : 'horizontal',
        position,
        from,
        to,
      });
    }
  }
  return guides;
}

/** Snaps the top-left corner of `moving` to a grid of `size` world units. */
export function snapRectToGrid(moving: Rect, size: number): SnapResult {
  if (size <= 0) return NO_SNAP;
  return {
    dx: Math.round(moving.x / size) * size - moving.x,
    dy: Math.round(moving.y / size) * size - moving.y,
    guides: [],
  };
}
