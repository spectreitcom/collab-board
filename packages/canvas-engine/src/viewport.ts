import type { Point, Rect, Size, Viewport, ZoomLimits } from './types.js';

export const DEFAULT_ZOOM_LIMITS: ZoomLimits = { min: 0.1, max: 4 };

export const IDENTITY_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };

export function worldToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  };
}

export function screenToWorld(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.zoom,
    y: (point.y - viewport.y) / viewport.zoom,
  };
}

export function clampZoom(zoom: number, limits: ZoomLimits = DEFAULT_ZOOM_LIMITS): number {
  return Math.min(Math.max(zoom, limits.min), limits.max);
}

/** Translates the viewport by a screen-space delta (e.g. a pointer drag). */
export function panBy(viewport: Viewport, delta: Point): Viewport {
  return { ...viewport, x: viewport.x + delta.x, y: viewport.y + delta.y };
}

/**
 * Changes zoom while keeping the world point under `anchor` (screen coordinates)
 * fixed on screen — used for mouse-wheel zoom relative to the cursor.
 */
export function zoomAt(
  viewport: Viewport,
  anchor: Point,
  nextZoom: number,
  limits: ZoomLimits = DEFAULT_ZOOM_LIMITS,
): Viewport {
  const zoom = clampZoom(nextZoom, limits);
  const worldAnchor = screenToWorld(anchor, viewport);
  return {
    zoom,
    x: anchor.x - worldAnchor.x * zoom,
    y: anchor.y - worldAnchor.y * zoom,
  };
}

/** World-space rectangle currently visible on a screen of the given size. */
export function visibleWorldRect(viewport: Viewport, screen: Size): Rect {
  const topLeft = screenToWorld({ x: 0, y: 0 }, viewport);
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: screen.width / viewport.zoom,
    height: screen.height / viewport.zoom,
  };
}
