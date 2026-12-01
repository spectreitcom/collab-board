import { boundingRect, expandRect, rectsIntersect } from './geometry.js';
import type { HitTarget, Rect, Size, Viewport } from './types.js';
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
  return targets.filter((t) => rectsIntersect(area, boundingRect(t.box))).map((t) => t.id);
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
