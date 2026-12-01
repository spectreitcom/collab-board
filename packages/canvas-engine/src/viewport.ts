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

/** Zooms by `factor` around the centre of the screen (zoom-in / zoom-out buttons). */
export function zoomBy(
  viewport: Viewport,
  screen: Size,
  factor: number,
  limits: ZoomLimits = DEFAULT_ZOOM_LIMITS,
): Viewport {
  return zoomAt(
    viewport,
    { x: screen.width / 2, y: screen.height / 2 },
    viewport.zoom * factor,
    limits,
  );
}

/** Viewport that centres `content` on the screen and fits it inside `padding` (screen px). */
export function zoomToFit(
  content: Rect,
  screen: Size,
  options: { padding?: number; limits?: ZoomLimits } = {},
): Viewport {
  const padding = options.padding ?? 48;
  const limits = options.limits ?? DEFAULT_ZOOM_LIMITS;
  const availableWidth = Math.max(1, screen.width - padding * 2);
  const availableHeight = Math.max(1, screen.height - padding * 2);
  const zoom =
    content.width > 0 && content.height > 0
      ? clampZoom(
          Math.min(availableWidth / content.width, availableHeight / content.height),
          limits,
        )
      : clampZoom(1, limits);
  const centreX = content.x + content.width / 2;
  const centreY = content.y + content.height / 2;
  return { zoom, x: screen.width / 2 - centreX * zoom, y: screen.height / 2 - centreY * zoom };
}
