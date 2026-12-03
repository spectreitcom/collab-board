import { compareTopicOrder } from './ordering.js';
import type { MindMapTree, TopicNode, TreeExtras, TreeRange, TreeRelationship } from './types.js';

const NO_CHILDREN: readonly string[] = [];

const isFloatingNode = (node: TopicNode, rootId: string) =>
  node.parentId === null && node.id !== rootId && (node.floatingPosition ?? null) !== null;

/**
 * Builds the tree under `rootId` plus the subtrees of floating topics (parentless topics with a `floatingPosition`).
 * Topics reachable from neither (orphans of a stale snapshot, summary topics without their summary) are left out.
 * Ordinary children are sorted by `(orderKey, id)`; summary topics are not among them but reached through their
 * summary (`extras.ranges`). Ranges of parents outside the tree, relationships with an end outside it and
 * relationships from a topic to itself are dropped.
 * Iterative, so arbitrarily deep trees are fine.
 */
export function buildTree(
  nodes: Iterable<TopicNode>,
  rootId: string,
  extras: TreeExtras = {},
): MindMapTree {
  const byId = new Map<string, TopicNode>();
  const childNodes = new Map<string, TopicNode[]>();
  const floatingNodes: TopicNode[] = [];
  for (const node of nodes) {
    byId.set(node.id, node);
    if (isFloatingNode(node, rootId)) floatingNodes.push(node);
    if (node.parentId === null || node.id === rootId || (node.summaryId ?? null) !== null) continue;
    const siblings = childNodes.get(node.parentId);
    if (siblings) siblings.push(node);
    else childNodes.set(node.parentId, [node]);
  }
  const root = byId.get(rootId);
  if (!root) throw new Error(`Mind map root ${rootId} is missing`);

  const rangesOfParent = new Map<string, TreeRange[]>();
  for (const range of extras.ranges ?? []) {
    const topic = byId.get(range.topicId ?? '');
    const valid =
      range.kind === 'SUMMARY' &&
      topic?.summaryId === range.id &&
      topic.parentId === range.parentTopicId;
    const entry: TreeRange = {
      id: range.id,
      kind: range.kind,
      parentTopicId: range.parentTopicId,
      memberIds: range.memberIds,
      topicId: valid ? topic.id : null,
    };
    const list = rangesOfParent.get(range.parentTopicId);
    if (list) list.push(entry);
    else rangesOfParent.set(range.parentTopicId, [entry]);
  }

  const treeNodes = new Map<string, TopicNode>();
  const children = new Map<string, readonly string[]>();
  const ranges = new Map<string, TreeRange>();
  const rangesByParent = new Map<string, readonly string[]>();
  const floating = floatingNodes.sort(compareTopicOrder);
  const stack = [root, ...floating];
  while (stack.length > 0) {
    const node = stack.pop()!;
    treeNodes.set(node.id, node);
    const sorted = (childNodes.get(node.id) ?? []).sort(compareTopicOrder);
    children.set(
      node.id,
      sorted.map((child) => child.id),
    );
    // Every topic has one parent (a summary topic one summary) and the roots' parentIds are ignored, so a walk from
    // the roots cannot cycle.
    stack.push(...sorted);
    const own = rangesOfParent.get(node.id);
    if (!own) continue;
    own.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    rangesByParent.set(
      node.id,
      own.map((range) => range.id),
    );
    for (const range of own) {
      ranges.set(range.id, range);
      if (range.topicId !== null) stack.push(byId.get(range.topicId)!);
    }
  }

  const relationships: TreeRelationship[] = [];
  for (const relationship of extras.relationships ?? []) {
    const { fromTopicId, toTopicId } = relationship;
    if (fromTopicId === toTopicId || !treeNodes.has(fromTopicId) || !treeNodes.has(toTopicId))
      continue;
    relationships.push({
      id: relationship.id,
      from: relationship.fromTopicId,
      to: relationship.toTopicId,
      controls: relationship.controls,
      dashed: false,
    });
  }
  return {
    rootId,
    nodes: treeNodes,
    children,
    floating: floating.map((node) => node.id),
    ranges,
    rangesByParent,
    relationships,
  };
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

/** Range ids of `parentId` (boundaries and summaries), sorted by id. */
export function rangesOf(tree: MindMapTree, parentId: string): readonly string[] {
  return tree.rangesByParent.get(parentId) ?? NO_CHILDREN;
}

/** Summary topics of `parentId`'s summaries, in range id order. */
export function summaryTopicsOf(tree: MindMapTree, parentId: string): string[] {
  const topics: string[] = [];
  for (const rangeId of rangesOf(tree, parentId)) {
    const topicId = tree.ranges.get(rangeId)!.topicId;
    if (topicId !== null) topics.push(topicId);
  }
  return topics;
}

/** Whether `id` is the summary topic of a summary in the tree. */
export function isSummaryTopic(tree: MindMapTree, id: string): boolean {
  const summaryId = tree.nodes.get(id)?.summaryId;
  return typeof summaryId === 'string' && tree.ranges.get(summaryId)?.topicId === id;
}

/** Whether `id` is a floating topic of the tree (a root of its own subtree). */
export function isFloatingRoot(tree: MindMapTree, id: string): boolean {
  return id !== tree.rootId && tree.nodes.get(id)?.parentId === null;
}

/** The root `id` hangs from: the map's root or a floating topic. */
export function componentRootOf(tree: MindMapTree, id: string): string {
  let current = id;
  for (let parent = parentOf(tree, current); parent !== null; parent = parentOf(tree, current)) {
    current = parent;
  }
  return current;
}

/**
 * The tree as displayed: collapsed topics stay, their descendants (summary topics and ranges included) are hidden.
 * Relationship ends that are hidden move to their nearest visible ancestor (`dashed`); a relationship whose ends meet
 * in one topic is dropped.
 */
export function visibleTree(tree: MindMapTree, collapsed: ReadonlySet<string>): MindMapTree {
  if (
    ![...collapsed].some((id) => childrenOf(tree, id).length > 0 || rangesOf(tree, id).length > 0)
  )
    return tree;

  const nodes = new Map<string, TopicNode>();
  const children = new Map<string, readonly string[]>();
  const ranges = new Map<string, TreeRange>();
  const rangesByParent = new Map<string, readonly string[]>();
  const stack = [tree.rootId, ...tree.floating];
  while (stack.length > 0) {
    const id = stack.pop()!;
    nodes.set(id, tree.nodes.get(id)!);
    const folded = collapsed.has(id);
    const visible = folded ? NO_CHILDREN : childrenOf(tree, id);
    children.set(id, visible);
    for (const child of visible) stack.push(child);
    const own = tree.rangesByParent.get(id);
    if (folded || !own) continue;
    rangesByParent.set(id, own);
    for (const rangeId of own) {
      const range = tree.ranges.get(rangeId)!;
      ranges.set(rangeId, range);
      if (range.topicId !== null) stack.push(range.topicId);
    }
  }

  const shown = (id: string) => {
    let current: string | null = id;
    while (current !== null && !nodes.has(current)) current = parentOf(tree, current);
    return current;
  };
  const relationships: TreeRelationship[] = [];
  for (const relationship of tree.relationships) {
    const from = shown(relationship.from);
    const to = shown(relationship.to);
    if (from === null || to === null || from === to) continue;
    const dashed = relationship.dashed || from !== relationship.from || to !== relationship.to;
    relationships.push({ ...relationship, from, to, dashed });
  }
  return {
    rootId: tree.rootId,
    nodes,
    children,
    floating: tree.floating,
    ranges,
    rangesByParent,
    relationships,
  };
}

/**
 * The tree within a focus (drill down): `focusId` becomes the root, with only its subtree (summary topics and the
 * ranges of its topics included); its ancestors, the other branches and the floating topics are left out. A
 * relationship end outside the focus moves to the focus topic (`dashed`); a relationship with both ends there is
 * dropped. The tree itself for the root and for ids outside the tree. Fold with `visibleTree` afterwards.
 */
export function focusedTree(tree: MindMapTree, focusId: string): MindMapTree {
  if (focusId === tree.rootId || !tree.nodes.has(focusId)) return tree;
  const nodes = new Map<string, TopicNode>();
  const children = new Map<string, readonly string[]>();
  const ranges = new Map<string, TreeRange>();
  const rangesByParent = new Map<string, readonly string[]>();
  const stack = [focusId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    nodes.set(id, tree.nodes.get(id)!);
    const own = childrenOf(tree, id);
    children.set(id, own);
    stack.push(...own);
    const owned = tree.rangesByParent.get(id);
    if (!owned) continue;
    rangesByParent.set(id, owned);
    for (const rangeId of owned) {
      const range = tree.ranges.get(rangeId)!;
      ranges.set(rangeId, range);
      if (range.topicId !== null) stack.push(range.topicId);
    }
  }

  const inside = (id: string) => (nodes.has(id) ? id : focusId);
  const relationships: TreeRelationship[] = [];
  for (const relationship of tree.relationships) {
    const from = inside(relationship.from);
    const to = inside(relationship.to);
    if (from === to) continue;
    const dashed = relationship.dashed || from !== relationship.from || to !== relationship.to;
    relationships.push({ ...relationship, from, to, dashed });
  }
  return { rootId: focusId, nodes, children, floating: [], ranges, rangesByParent, relationships };
}

/**
 * Index of the root child that `id` descends from (the root child itself included), among the root's children in
 * order — what branch colouring keys on, so a whole branch shares it. `null` for the root, the root's summary topics,
 * floating subtrees and ids outside the tree. Folding does not change the index; hidden topics are simply absent from a visible tree.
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
  const index = childrenOf(tree, tree.rootId).indexOf(current);
  return index < 0 ? null : index; // a summary topic of the root
}
