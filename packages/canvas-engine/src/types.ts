export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Axis-aligned rectangle; (x, y) is the top-left corner. */
export interface Rect extends Point, Size {}

/**
 * Viewport over the unbounded world (spec section 23).
 * `x`/`y` is the screen-space offset of the world origin, `zoom` the scale factor.
 *
 *   screen = world * zoom + viewport
 *   world  = (screen - viewport) / zoom
 */
export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface ZoomLimits {
  readonly min: number;
  readonly max: number;
}
