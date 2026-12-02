import { compareTopicOrder } from './ordering.js';
import type { MindMapTree, TopicNode } from './types.js';

const NO_CHILDREN: readonly string[] = [];

/**
 * Builds the attached tree under `rootId`. Topics not reachable from the root (floating topics, orphans of a stale
 * snapshot) are left out. Children are sorted by `(orderKey, id)`. Iterative, so arbitrarily deep trees are fine.
 */
export function buildTree(nodes: Iterable<TopicNode>, rootId: string): MindMapTree {
  const byId = new Map<string, TopicNode>();
  const childNodes = new Map<string, TopicNode[]>();
  for (const node of nodes) {
    byId.set(node.id, node);
    if (node.parentId === null || node.id === rootId) continue;
    const siblings = childNodes.get(node.parentId);
    if (siblings) siblings.push(node);
    else childNodes.set(node.parentId, [node]);
  }
  const root = byId.get(rootId);
  if (!root) throw new Error(`Mind map root ${rootId} is missing`);

  const treeNodes = new Map<string, TopicNode>();
  const children = new Map<string, readonly string[]>();
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    treeNodes.set(node.id, node);
    const sorted = (childNodes.get(node.id) ?? []).sort(compareTopicOrder);
    children.set(
      node.id,
      sorted.map((child) => child.id),
    );
    // Every topic has one parent and the root's own parentId is ignored, so a walk from the root cannot cycle.
    stack.push(...sorted);
  }
  return { rootId, nodes: treeNodes, children };
}

export function childrenOf(tree: MindMapTree, id: string): readonly string[] {
  return tree.children.get(id) ?? NO_CHILDREN;
}

/** Parent id, or `null` for the root and for ids outside the tree. */
export function parentOf(tree: MindMapTree, id: string): string | null {
  if (id === tree.rootId) return null;
  return tree.nodes.get(id)?.parentId ?? null;
}

/** Distance from the root (the root is 0). */
export function depthOf(tree: MindMapTree, id: string): number {
  let depth = 0;
  for (let current = parentOf(tree, id); current !== null; current = parentOf(tree, current))
    depth++;
  return depth;
}

/** Whether `ancestorId` is a strict ancestor of `id`. */
export function isAncestor(tree: MindMapTree, ancestorId: string, id: string): boolean {
  for (let current = parentOf(tree, id); current !== null; current = parentOf(tree, current)) {
    if (current === ancestorId) return true;
  }
  return false;
}

/** The tree as displayed: collapsed topics stay, their descendants are hidden. */
export function visibleTree(tree: MindMapTree, collapsed: ReadonlySet<string>): MindMapTree {
  if (![...collapsed].some((id) => childrenOf(tree, id).length > 0)) return tree;

  const nodes = new Map<string, TopicNode>();
  const children = new Map<string, readonly string[]>();
  const stack = [tree.rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    nodes.set(id, tree.nodes.get(id)!);
    const visible = collapsed.has(id) ? NO_CHILDREN : childrenOf(tree, id);
    children.set(id, visible);
    for (const child of visible) stack.push(child);
  }
  return { rootId: tree.rootId, nodes, children };
}

/**
 * Index of the root child that `id` descends from (the root child itself included), among the root's children in
 * order — what branch colouring keys on, so a whole branch shares it. `null` for the root and for ids outside the tree
 * (floating topics). Folding does not change the index; hidden topics are simply absent from a visible tree.
 */
export function branchIndexOf(tree: MindMapTree, id: string): number | null {
  if (id === tree.rootId || !tree.nodes.has(id)) return null;
  let current = id;
  for (
    let parent = parentOf(tree, current);
    parent !== tree.rootId;
    parent = parentOf(tree, current)
  ) {
    if (parent === null) return null;
    current = parent;
  }
  return childrenOf(tree, tree.rootId).indexOf(current);
}
