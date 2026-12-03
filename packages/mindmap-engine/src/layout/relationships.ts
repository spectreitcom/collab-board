import type { MapPoint, MindMapTree, Rect, RelationshipGeometry, TopicBox } from '../types.js';

/** Centre of a rect. */
export const centreOf = (rect: Rect): MapPoint => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

/** The midpoint of `rect`'s edge that is nearest to `target` (ties: top, bottom, left, right). */
export function nearestEdgeMidpoint(rect: Rect, target: MapPoint): MapPoint {
  const { x: cx, y: cy } = centreOf(rect);
  const candidates: MapPoint[] = [
    { x: cx, y: rect.y },
    { x: cx, y: rect.y + rect.height },
    { x: rect.x, y: cy },
    { x: rect.x + rect.width, y: cy },
  ];
  let best = candidates[0]!;
  let bestDistance = Infinity;
  for (const point of candidates) {
    const distance = Math.hypot(point.x - target.x, point.y - target.y);
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Relationship curves of the tree (ends already resolved to displayed topics by `visibleTree`): a cubic Bézier from
 * the edge midpoint of each box nearest to the other box's centre, the control points at the ends plus `controls`.
 * Linear in the number of relationships.
 */
export function relationshipGeometry(
  tree: MindMapTree,
  boxes: ReadonlyMap<string, TopicBox>,
): RelationshipGeometry[] {
  const result: RelationshipGeometry[] = [];
  for (const relationship of tree.relationships) {
    const from = boxes.get(relationship.from);
    const to = boxes.get(relationship.to);
    if (!from || !to) continue;
    const start = nearestEdgeMidpoint(from, centreOf(to));
    const end = nearestEdgeMidpoint(to, centreOf(from));
    const [first, second] = relationship.controls;
    const c1 = { x: start.x + first.dx, y: start.y + first.dy };
    const c2 = { x: end.x + second.dx, y: end.y + second.dy };
    result.push({
      id: relationship.id,
      points: [start.x, start.y, c1.x, c1.y, c2.x, c2.y, end.x, end.y],
      // The curve at t = 0.5.
      labelAt: {
        x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
        y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
      },
      dashed: relationship.dashed,
    });
  }
  return result;
}
