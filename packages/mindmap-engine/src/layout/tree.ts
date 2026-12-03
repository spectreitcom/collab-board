import type { MindMapTree, TopicBox } from '../types.js';
import { type Gaps, type ShapeCache, type SubtreeShape, shapeSubtree } from './logic.js';

/**
 * Tree (indented list): every topic's children are stacked below it, each `gaps.level` (the indent) to the right of
 * the parent's left edge, `gaps.sibling` apart (also from the parent). A subtree occupies a vertical band that no
 * other subtree intersects, so boxes cannot overlap. Summary topics sit right of their members (see `stackBands`).
 * The root's centre is at the origin.
 */
export function layoutTree(
  tree: MindMapTree,
  gaps: Gaps,
  cache: ShapeCache,
): Map<string, TopicBox> {
  const shape = shapeSubtree(tree, tree.rootId, 'INDENTED', gaps, cache);
  const boxes = new Map<string, TopicBox>();
  const stack: Array<{ shape: SubtreeShape; x: number; y: number }> = [
    { shape, x: -shape.main / 2, y: -shape.cross / 2 },
  ];
  while (stack.length > 0) {
    const { shape: current, x, y } = stack.pop()!;
    boxes.set(current.id, { x, y, width: current.main, height: current.cross, side: 'INDENT' });
    // Reverse push keeps the output in pre-order, siblings in order.
    for (let i = current.children.length - 1; i >= 0; i--) {
      stack.push({
        shape: current.children[i]!,
        x: x + gaps.level + current.childMains[i]!,
        y: y + current.childOffsets[i]!,
      });
    }
  }
  return boxes;
}
