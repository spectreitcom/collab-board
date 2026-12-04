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

/**
 * Element transform in world coordinates. `(x, y)` is the top-left corner of the unrotated box and the rotation
 * origin; `rotation` is in degrees, clockwise on screen (y axis points down). Same convention as Konva nodes.
 */
export interface Box extends Rect {
  readonly rotation: number;
}

/** Outline used for hit testing; every shape is inscribed in its box. */
export type HitShape =
  'rect' | 'ellipse' | 'diamond' | 'triangle' | 'terminator' | 'parallelogram' | 'preparation';

export interface HitTarget {
  readonly id: string;
  readonly box: Box;
  readonly shape?: HitShape;
}
