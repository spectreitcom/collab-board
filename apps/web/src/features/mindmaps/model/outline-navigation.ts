import {
  childrenOf,
  type MindMapTree,
  type NavigationDirection,
  parentOf,
  rangesOf,
} from '@board/mindmap-engine';

/**
 * The rows under `id` in the outline: its ordinary children in order, each summary topic right after the last member of
 * its summary (summaries ending at the same member in range id order). Summary topics without a member among the
 * children are left out, as on the map.
 */
export function outlineChildren(tree: MindMapTree, id: string): readonly string[] {
  const children = childrenOf(tree, id);
  const after = new Map<number, string[]>();
  for (const rangeId of rangesOf(tree, id)) {
    const range = tree.ranges.get(rangeId)!;
    if (range.kind !== 'SUMMARY' || range.topicId === null) continue;
    const members = new Set(range.memberIds);
    const last = children.findLastIndex((child) => members.has(child));
    if (last < 0) continue;
    const list = after.get(last);
    if (list) list.push(range.topicId);
    else after.set(last, [range.topicId]);
  }
  if (after.size === 0) return children;
  return children.flatMap((child, i) => [child, ...(after.get(i) ?? [])]);
}

/** The rows of the outline: the visible topics depth first (see `outlineChildren`), then the floating subtrees. */
export function outlineRows(visible: MindMapTree): string[] {
  const rows: string[] = [];
  const stack = [...visible.floating].reverse();
  stack.push(visible.rootId);
  while (stack.length > 0) {
    const id = stack.pop()!;
    rows.push(id);
    const children = outlineChildren(visible, id);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
  return rows;
}

/**
 * Keyboard navigation in the outline (not spatial): ↑ / ↓ the previous / next visible row, ← the parent, → the first
 * visible child row. Stays on `from` when there is nothing in that direction.
 */
export function navigateOutline(
  visible: MindMapTree,
  from: string,
  direction: NavigationDirection,
): string {
  if (!visible.nodes.has(from)) return from;
  switch (direction) {
    case 'left':
      return parentOf(visible, from) ?? from;
    case 'right':
      return outlineChildren(visible, from)[0] ?? from;
    case 'up':
    case 'down': {
      const rows = outlineRows(visible);
      const index = rows.indexOf(from);
      return rows[index + (direction === 'up' ? -1 : 1)] ?? from;
    }
  }
}
