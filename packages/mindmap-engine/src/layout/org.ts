import type { MindMapTree, TopicBox } from '../types.js';
import { type Gaps, type ShapeCache, layoutSingleTree } from './logic.js';

/** Org chart (down): the logic tree with the axes swapped — children below, siblings left to right. */
export function layoutOrgDown(
  tree: MindMapTree,
  gaps: Gaps,
  cache: ShapeCache,
): Map<string, TopicBox> {
  return layoutSingleTree(tree, 'VERTICAL', 'DOWN', gaps, cache);
}
