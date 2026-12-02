import {
  childrenOf,
  type MindMapTree,
  type NavigationDirection,
  parentOf,
} from '@board/mindmap-engine';

/** The rows of the outline: the visible topics depth first, children in their order. */
export function outlineRows(visible: MindMapTree): string[] {
  const rows: string[] = [];
  const stack = [visible.rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    rows.push(id);
    const children = childrenOf(visible, id);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
  return rows;
}

/**
 * Keyboard navigation in the outline (not spatial): ↑ / ↓ the previous / next visible row, ← the parent, → the first
 * visible child. Stays on `from` when there is nothing in that direction.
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
      return childrenOf(visible, from)[0] ?? from;
    case 'up':
    case 'down': {
      const rows = outlineRows(visible);
      const index = rows.indexOf(from);
      return rows[index + (direction === 'up' ? -1 : 1)] ?? from;
    }
  }
}
