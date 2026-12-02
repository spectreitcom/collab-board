import { childrenOf } from '../tree.js';
import type { BoxDirection, MindMapTree, TopicBox, TopicSide } from '../types.js';
import { type Gaps, type ShapeCache, placeSubtree, shapeSubtree, stackShapes } from './logic.js';

/**
 * Balanced map: the root at the origin, its children split by their fixed `side` (a missing side counts as
 * `RIGHT`), each side a logic tree; the left one mirrored on x. Both sides stack top to bottom in sibling order and
 * are centred on the root independently, so growing one side never moves the other.
 */
export function layoutMap(tree: MindMapTree, gaps: Gaps, cache: ShapeCache): Map<string, TopicBox> {
  const root = tree.nodes.get(tree.rootId)!;
  const boxes = new Map<string, TopicBox>([
    [
      root.id,
      {
        x: -root.width / 2,
        y: -root.height / 2,
        width: root.width,
        height: root.height,
        side: 'RIGHT',
      },
    ],
  ]);
  const sides: Record<TopicSide, string[]> = { LEFT: [], RIGHT: [] };
  for (const id of childrenOf(tree, root.id)) sides[tree.nodes.get(id)!.side ?? 'RIGHT'].push(id);

  const placeSide = (ids: readonly string[], direction: BoxDirection) => {
    const shapes = ids.map((id) => shapeSubtree(tree, id, 'HORIZONTAL', gaps.sibling, cache));
    const { span, offsets } = stackShapes(shapes, gaps.sibling);
    shapes.forEach((shape, i) => {
      placeSubtree(
        shape,
        root.width / 2 + gaps.level,
        offsets[i]! - span / 2,
        direction,
        gaps.level,
        boxes,
      );
    });
  };
  placeSide(sides.RIGHT, 'RIGHT');
  placeSide(sides.LEFT, 'LEFT');
  return boxes;
}
