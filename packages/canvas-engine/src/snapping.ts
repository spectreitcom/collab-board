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

function stops(rect: Rect, axis: 'x' | 'y'): number[] {
  return axis === 'x'
    ? [rect.x, rect.x + rect.width / 2, rect.x + rect.width]
    : [rect.y, rect.y + rect.height / 2, rect.y + rect.height];
}

function bestOffset(moving: number[], targets: number[], threshold: number): number | null {
  let best: number | null = null;
  for (const m of moving) {
    for (const t of targets) {
      const offset = t - m;
      if (Math.abs(offset) <= threshold && (best === null || Math.abs(offset) < Math.abs(best)))
        best = offset;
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
  const xs = others.flatMap((r) => stops(r, 'x'));
  const ys = others.flatMap((r) => stops(r, 'y'));
  const dx = bestOffset(stops(moving, 'x'), xs, threshold) ?? 0;
  const dy = bestOffset(stops(moving, 'y'), ys, threshold) ?? 0;
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, guides: guidesFor(snapped, others) };
}

const EPSILON = 0.01;

function guidesFor(rect: Rect, others: readonly Rect[]): SnapGuide[] {
  const guides: SnapGuide[] = [];
  for (const axis of ['x', 'y'] as const) {
    for (const position of stops(rect, axis)) {
      const aligned = others.filter((o) =>
        stops(o, axis).some((s) => Math.abs(s - position) < EPSILON),
      );
      if (aligned.length === 0) continue;
      const span = [rect, ...aligned];
      if (axis === 'x') {
        guides.push({
          orientation: 'vertical',
          position,
          from: Math.min(...span.map((r) => r.y)),
          to: Math.max(...span.map((r) => r.y + r.height)),
        });
      } else {
        guides.push({
          orientation: 'horizontal',
          position,
          from: Math.min(...span.map((r) => r.x)),
          to: Math.max(...span.map((r) => r.x + r.width)),
        });
      }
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
