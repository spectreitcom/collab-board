import type { BoxDirection, Rect } from '../types.js';

/**
 * Branch connector from a parent to a child growing in `direction`: a cubic Bézier from the parent's facing edge to
 * the child's near edge, both control points at the midpoint of the gap so the curve leaves and enters straight.
 * Returns `[x0, y0, c1x, c1y, c2x, c2y, x1, y1]`. MM2 adds the straight and elbow line styles.
 */
export function connectorPath(parent: Rect, child: Rect, direction: BoxDirection): number[] {
  switch (direction) {
    case 'RIGHT':
    case 'LEFT': {
      const startX = direction === 'RIGHT' ? parent.x + parent.width : parent.x;
      const endX = direction === 'RIGHT' ? child.x : child.x + child.width;
      const startY = parent.y + parent.height / 2;
      const endY = child.y + child.height / 2;
      const midX = (startX + endX) / 2;
      return [startX, startY, midX, startY, midX, endY, endX, endY];
    }
    case 'DOWN': {
      const startX = parent.x + parent.width / 2;
      const endX = child.x + child.width / 2;
      const startY = parent.y + parent.height;
      const endY = child.y;
      const midY = (startY + endY) / 2;
      return [startX, startY, startX, midY, endX, midY, endX, endY];
    }
  }
}
