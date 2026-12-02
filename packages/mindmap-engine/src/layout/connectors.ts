import type { BoxDirection, LineStyle, Rect } from '../types.js';

/**
 * Branch connector from a parent to a child growing in `direction`, as a flat `[x, y, …]` list.
 *
 * Anchors: for `RIGHT` / `LEFT` / `DOWN` the parent's facing edge (centre) and the child's near edge (centre); for
 * `INDENT` (the `TREE` layout) the parent's bottom edge in the middle of the indent and the child's left edge.
 *
 * - `CURVED`: a cubic Bézier `[x0, y0, c1x, c1y, c2x, c2y, x1, y1]`. For `RIGHT` / `LEFT` / `DOWN` both control points
 *   sit at the midpoint of the gap, so the curve leaves and enters straight; for `INDENT` both sit at the elbow's
 *   corner, which rounds it.
 * - `STRAIGHT`: the two anchors `[x0, y0, x1, y1]`.
 * - `ELBOW`: an orthogonal polyline — through the middle of the gap, or for `INDENT` down then right.
 */
export function connectorPath(
  parent: Rect,
  child: Rect,
  direction: BoxDirection,
  lineStyle: LineStyle = 'CURVED',
): number[] {
  switch (direction) {
    case 'RIGHT':
    case 'LEFT': {
      const startX = direction === 'RIGHT' ? parent.x + parent.width : parent.x;
      const endX = direction === 'RIGHT' ? child.x : child.x + child.width;
      const startY = parent.y + parent.height / 2;
      const endY = child.y + child.height / 2;
      if (lineStyle === 'STRAIGHT') return [startX, startY, endX, endY];
      // The curve's control points are the elbow's corners.
      const midX = (startX + endX) / 2;
      return [startX, startY, midX, startY, midX, endY, endX, endY];
    }
    case 'DOWN': {
      const startX = parent.x + parent.width / 2;
      const endX = child.x + child.width / 2;
      const startY = parent.y + parent.height;
      const endY = child.y;
      if (lineStyle === 'STRAIGHT') return [startX, startY, endX, endY];
      const midY = (startY + endY) / 2;
      return [startX, startY, startX, midY, endX, midY, endX, endY];
    }
    case 'INDENT': {
      const startX = (parent.x + child.x) / 2;
      const startY = parent.y + parent.height;
      const endX = child.x;
      const endY = child.y + child.height / 2;
      switch (lineStyle) {
        case 'STRAIGHT':
          return [startX, startY, endX, endY];
        case 'ELBOW':
          return [startX, startY, startX, endY, endX, endY];
        case 'CURVED':
          return [startX, startY, startX, endY, startX, endY, endX, endY];
      }
    }
  }
}
