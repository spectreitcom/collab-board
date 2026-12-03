import { childrenOf } from '../tree.js';
import type { MindMapTree, TopicBox, TopicSide } from '../types.js';
import {
  type Gaps,
  type ShapeCache,
  type TidyDirection,
  placeSubtree,
  shapeSubtree,
} from './logic.js';
import { rootRangeSide, stackBands, summaryBandsOf } from './ranges.js';

/**
 * Balanced map: the root at the origin, its children split by their fixed `side` (a missing side counts as
 * `RIGHT`), each side a logic tree; the left one mirrored on x. Both sides stack top to bottom in sibling order and
 * are centred on the root independently, so growing one side never moves the other.
 *
 * Left-side ordering: the left side also runs top to bottom in sibling order (not clockwise, which would put the left
 * side bottom to top). Both sides then read in the outline's order, Up/Down follow the sibling order on either side,
 * and the left side looks exactly like `LOGIC_LEFT`.
 *
 * A summary over root children belongs to the side of its first member and spans only that side's children.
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

  const placeSide = (ids: readonly string[], side: TopicSide) => {
    const direction: TidyDirection = side;
    const shape = (id: string) => shapeSubtree(tree, id, 'HORIZONTAL', gaps, cache);
    const shapes = ids.map(shape);
    const summaries = summaryBandsOf(
      tree,
      root.id,
      ids,
      shape,
      (range) => rootRangeSide(tree, range) === side,
    );
    const { span, offsets, mains } = stackBands(shapes, summaries, gaps.sibling);
    [...shapes, ...summaries.map((band) => band.shape)].forEach((subtree, i) => {
      placeSubtree(
        subtree,
        root.width / 2 + gaps.level + mains[i]!,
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
