import { boundingRect, boxBoundsIntersect, expandRect } from './geometry.js';
import type { Box, HitTarget, Rect, Size, Viewport } from './types.js';
import { visibleWorldRect } from './viewport.js';

/** Smallest on-screen distance between grid lines, in pixels. */
const MIN_GRID_SCREEN_SPACING = 10;

/** World spacing of grid lines: `base`, doubled until lines are at least 10 px apart on screen. */
export function gridSpacing(zoom: number, base: number): number {
  let spacing = base;
  while (spacing * zoom < MIN_GRID_SCREEN_SPACING) spacing *= 2;
  return spacing;
}

/** World coordinates of the grid lines inside `view`. */
export function gridLines(
  view: Rect,
  spacing: number,
): { vertical: number[]; horizontal: number[] } {
  const lines = (from: number, to: number) => {
    const result: number[] = [];
    for (let i = Math.ceil(from / spacing); i * spacing <= to; i++) result.push(i * spacing || 0);
    return result;
  };
  return {
    vertical: lines(view.x, view.x + view.width),
    horizontal: lines(view.y, view.y + view.height),
  };
}

/** Viewport culling: ids of targets whose bounds intersect the view grown by `margin` (world units). */
export function cullTargets(targets: readonly HitTarget[], view: Rect, margin = 0): string[] {
  const area = expandRect(view, margin);
  const ids: string[] = [];
  for (const target of targets) if (boxBoundsIntersect(area, target.box)) ids.push(target.id);
  return ids;
}

/**
 * Bounds of a scene in one flat `Float64Array`, built once per scene change and queried on every viewport change
 * (W0 measurements: the flat layout makes culling ~4× faster than walking `{ id, box }` objects). Immutable: rebuild
 * it with `SceneIndex.from` when the elements change. Queries return the same ids, in the same order, as
 * `cullTargets` / `idsInRect` over the same targets.
 */
export class SceneIndex {
  private constructor(
    readonly ids: readonly string[],
    /** Per target: x, y, x + width, y + height of its bounding rectangle. */
    private readonly bounds: Float64Array,
  ) {}

  static from(targets: readonly { readonly id: string; readonly box: Box }[]): SceneIndex {
    const ids: string[] = new Array<string>(targets.length);
    const bounds = new Float64Array(targets.length * 4);
    for (let i = 0; i < targets.length; i++) {
      const { id, box } = targets[i]!;
      const rect = box.rotation % 360 === 0 ? box : boundingRect(box);
      ids[i] = id;
      bounds[i * 4] = rect.x;
      bounds[i * 4 + 1] = rect.y;
      bounds[i * 4 + 2] = rect.x + rect.width;
      bounds[i * 4 + 3] = rect.y + rect.height;
    }
    return new SceneIndex(ids, bounds);
  }

  get size(): number {
    return this.ids.length;
  }

  /** Ids whose bounds intersect `rect` (edges inclusive), in index order. */
  intersecting(rect: Rect): string[] {
    const { ids, bounds } = this;
    const x0 = rect.x;
    const y0 = rect.y;
    const x1 = rect.x + rect.width;
    const y1 = rect.y + rect.height;
    const result: string[] = [];
    for (let i = 0, o = 0; i < ids.length; i++, o += 4) {
      if (
        x0 <= bounds[o + 2]! &&
        bounds[o]! <= x1 &&
        y0 <= bounds[o + 3]! &&
        bounds[o + 1]! <= y1
      ) {
        result.push(ids[i]!);
      }
    }
    return result;
  }

  /** Viewport culling: same as `cullTargets(targets, view, margin)`. */
  cull(view: Rect, margin = 0): string[] {
    return this.intersecting(expandRect(view, margin));
  }
}

/**
 * World region to mount elements for: the visible area grown by `overscan` screens, snapped outwards to tiles of
 * `tileSize` screen pixels. It changes only when the view crosses a tile boundary, so small pans and zooms reuse
 * the previous culling result.
 */
export function cullRegion(
  viewport: Viewport,
  screen: Size,
  options: { tileSize?: number; overscan?: number } = {},
): Rect {
  const tileSize = options.tileSize ?? 512;
  const overscan = options.overscan ?? 0.5;
  const view = visibleWorldRect(viewport, screen);
  const grown = expandRect(
    view,
    (Math.max(screen.width, screen.height) * overscan) / viewport.zoom,
  );
  // Tile size in world units, from a zoom rounded to half-octaves so it does not change continuously.
  const zoomStep = 2 ** (Math.round(Math.log2(viewport.zoom) * 2) / 2);
  const tile = tileSize / zoomStep;
  const x = Math.floor(grown.x / tile) * tile;
  const y = Math.floor(grown.y / tile) * tile;
  return {
    x,
    y,
    width: Math.ceil((grown.x + grown.width) / tile) * tile - x,
    height: Math.ceil((grown.y + grown.height) / tile) * tile - y,
  };
}
