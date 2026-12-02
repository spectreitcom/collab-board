import { keyBetween, keysBetween } from './ordering.js';
import { childrenOf, isAncestor, parentOf } from './tree.js';
import type { MindMapLayoutKind, MindMapTree, TopicSide } from './types.js';

/** A new topic. Titles of new topics are empty; the UI starts editing it (`TreeEdit.edit`). */
export interface TreeEditAdd {
  readonly id: string;
  readonly parentId: string;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  readonly title: string;
}

export interface TreeEditMove {
  readonly id: string;
  readonly parentId: string;
  readonly orderKey: string;
  readonly side: TopicSide | null;
}

/** The result of a structure edit: what the web store applies, then selects. Pure data; the server is not asked. */
export interface TreeEdit {
  readonly add?: readonly TreeEditAdd[];
  readonly move?: readonly TreeEditMove[];
  readonly remove?: readonly string[];
  readonly select: string;
  /** Whether the UI starts editing the selected topic (true for creation). */
  readonly edit: boolean;
}

export interface MoveTarget {
  readonly parentId: string;
  /** Position among the target's children, not counting the moved topic itself. Clamped to the valid range. */
  readonly index: number;
  /** Side for root children; defaults to the topic's current side, else the lighter side. */
  readonly side?: TopicSide;
}

const noop = (id: string): TreeEdit => ({ select: id, edit: false });

/** Number of topics (including `id`) in the subtree; `skip` leaves one subtree out. */
function subtreeSize(tree: MindMapTree, id: string, skip?: string): number {
  let count = 0;
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === skip) continue;
    count++;
    stack.push(...childrenOf(tree, current));
  }
  return count;
}

/** The root-child side with fewer topics; a tie goes to `RIGHT`. `skip` leaves out a subtree being moved. */
function lighterSide(tree: MindMapTree, skip?: string): TopicSide {
  const weight: Record<TopicSide, number> = { LEFT: 0, RIGHT: 0 };
  for (const id of childrenOf(tree, tree.rootId)) {
    weight[tree.nodes.get(id)!.side ?? 'RIGHT'] += subtreeSize(tree, id, skip);
  }
  return weight.LEFT < weight.RIGHT ? 'LEFT' : 'RIGHT';
}

/** Side stored for a child of `parentId`: only root children have one. */
function sideFor(
  tree: MindMapTree,
  parentId: string,
  preferred?: TopicSide | null,
): TopicSide | null {
  if (parentId !== tree.rootId) return null;
  return preferred ?? lighterSide(tree);
}

function orderKeyOf(tree: MindMapTree, id: string | undefined): string | null {
  return id === undefined ? null : tree.nodes.get(id)!.orderKey;
}

/** Keys longer than this make a sibling group rebalance (same limit as the canvas engine; the API allows 128). */
export const MAX_ORDER_KEY_LENGTH = 32;

interface KeyAssignment {
  /** Keys for the requested topics (all siblings after a rebalance). */
  readonly keys: ReadonlyMap<string, string>;
  /** Existing siblings that had to be re-keyed because their neighbours were tied or the keys grew too long. */
  readonly rekeyed: readonly TreeEditMove[];
}

/**
 * Keys for `fresh` topics (a contiguous run, new or moved) inside the sibling order `finalIds`. Normally only the
 * fresh topics get keys, between their neighbours. When the neighbours are tied (concurrent edits) or the keys would
 * get too long, the whole group is re-keyed and the changed existing siblings are returned in `rekeyed`.
 */
function assignKeys(
  tree: MindMapTree,
  finalIds: readonly string[],
  fresh: readonly string[],
): KeyAssignment {
  const isFresh = new Set(fresh);
  const first = finalIds.findIndex((id) => isFresh.has(id));
  const last = first + fresh.length - 1;
  const keys = ((): string[] | null => {
    try {
      const between = keysBetween(
        orderKeyOf(tree, finalIds[first - 1]),
        orderKeyOf(tree, finalIds[last + 1]),
        fresh.length,
      );
      return between.some((key) => key.length > MAX_ORDER_KEY_LENGTH) ? null : between;
    } catch {
      return null; // tied or inverted neighbour keys
    }
  })();
  if (keys) {
    return {
      keys: new Map(finalIds.slice(first, last + 1).map((id, i) => [id, keys[i]!])),
      rekeyed: [],
    };
  }
  const all = keysBetween(null, null, finalIds.length);
  const assigned = new Map(finalIds.map((id, i) => [id, all[i]!]));
  const rekeyed: TreeEditMove[] = [];
  for (const id of finalIds) {
    const node = tree.nodes.get(id);
    if (!node || isFresh.has(id)) continue;
    rekeyed.push({ id, parentId: node.parentId!, orderKey: assigned.get(id)!, side: node.side });
  }
  return { keys: assigned, rekeyed };
}

/** `ids` placed in `list` right after `afterId` (`null` puts them first). */
function insertAfter(
  list: readonly string[],
  afterId: string | null,
  ids: readonly string[],
): string[] {
  const index = afterId === null ? 0 : list.indexOf(afterId) + 1;
  return [...list.slice(0, index), ...ids, ...list.slice(index)];
}

export function addChild(tree: MindMapTree, id: string, newId: () => string): TreeEdit {
  const siblings = childrenOf(tree, id);
  const topicId = newId();
  const { keys, rekeyed } = assignKeys(tree, [...siblings, topicId], [topicId]);
  return {
    add: [
      {
        id: topicId,
        parentId: id,
        orderKey: keys.get(topicId)!,
        side: sideFor(tree, id),
        title: '',
      },
    ],
    ...(rekeyed.length > 0 && { move: rekeyed }),
    select: topicId,
    edit: true,
  };
}

/**
 * Adds a sibling next to `id`. On the root it adds a child instead. A new root child joins the side of the topic it
 * is placed next to (not the lighter side), so it appears right beside the topic Enter was pressed on.
 */
export function addSibling(
  tree: MindMapTree,
  id: string,
  newId: () => string,
  where: 'after' | 'before',
): TreeEdit {
  const parentId = parentOf(tree, id);
  if (parentId === null) return addChild(tree, id, newId);
  const node = tree.nodes.get(id)!;
  const siblings = childrenOf(tree, parentId);
  const topicId = newId();
  const afterId = where === 'after' ? id : (siblings[siblings.indexOf(id) - 1] ?? null);
  const { keys, rekeyed } = assignKeys(tree, insertAfter(siblings, afterId, [topicId]), [topicId]);
  return {
    add: [
      {
        id: topicId,
        parentId,
        orderKey: keys.get(topicId)!,
        side: sideFor(tree, parentId, node.side),
        title: '',
      },
    ],
    ...(rekeyed.length > 0 && { move: rekeyed }),
    select: topicId,
    edit: true,
  };
}

/** The new topic takes `id`'s place (parent, position, side) and `id` becomes its only child. No-op on the root. */
export function insertParent(tree: MindMapTree, id: string, newId: () => string): TreeEdit {
  const node = tree.nodes.get(id)!;
  if (id === tree.rootId || node.parentId === null) return noop(id);
  const topicId = newId();
  return {
    add: [
      {
        id: topicId,
        parentId: node.parentId,
        orderKey: node.orderKey,
        side: node.side,
        title: '',
      },
    ],
    move: [{ id, parentId: topicId, orderKey: keyBetween(null, null), side: null }],
    select: topicId,
    edit: true,
  };
}

/**
 * Siblings that count as neighbours for keyboard moves. Root children of a `MAP` (the default) form one group per
 * side, so a topic never jumps to the other side by moving up or down.
 */
function siblingGroup(
  tree: MindMapTree,
  id: string,
  parentId: string,
  layout?: MindMapLayoutKind,
): readonly string[] {
  const siblings = childrenOf(tree, parentId);
  if (parentId !== tree.rootId || (layout !== undefined && layout !== 'MAP')) return siblings;
  const side = tree.nodes.get(id)!.side ?? 'RIGHT';
  return siblings.filter((sibling) => (tree.nodes.get(sibling)!.side ?? 'RIGHT') === side);
}

/** Moves `id` one place up (`-1`) or down (`1`) among its siblings (within its side group in `MAP`). */
export function moveAmongSiblings(
  tree: MindMapTree,
  id: string,
  dir: -1 | 1,
  layout?: MindMapLayoutKind,
): TreeEdit {
  const parentId = parentOf(tree, id);
  if (parentId === null) return noop(id);
  const group = siblingGroup(tree, id, parentId, layout);
  const target = group[group.indexOf(id) + dir];
  if (target === undefined) return noop(id);
  const others = childrenOf(tree, parentId).filter((sibling) => sibling !== id);
  const afterId = dir === -1 ? (others[others.indexOf(target) - 1] ?? null) : target;
  const { keys, rekeyed } = assignKeys(tree, insertAfter(others, afterId, [id]), [id]);
  return {
    move: [{ id, parentId, orderKey: keys.get(id)!, side: tree.nodes.get(id)!.side }, ...rekeyed],
    select: id,
    edit: false,
  };
}

/** `id` becomes the last child of its previous sibling. No-op without one. */
export function indent(tree: MindMapTree, id: string, layout?: MindMapLayoutKind): TreeEdit {
  const parentId = parentOf(tree, id);
  if (parentId === null) return noop(id);
  const group = siblingGroup(tree, id, parentId, layout);
  const previous = group[group.indexOf(id) - 1];
  if (previous === undefined) return noop(id);
  const { keys, rekeyed } = assignKeys(tree, [...childrenOf(tree, previous), id], [id]);
  return {
    move: [{ id, parentId: previous, orderKey: keys.get(id)!, side: null }, ...rekeyed],
    select: id,
    edit: false,
  };
}

/** `id` becomes the sibling after its parent. No-op for root children and the root. */
export function outdent(tree: MindMapTree, id: string): TreeEdit {
  const parentId = parentOf(tree, id);
  if (parentId === null || parentId === tree.rootId) return noop(id);
  const parent = tree.nodes.get(parentId)!;
  const grandParentId = parent.parentId!;
  const { keys, rekeyed } = assignKeys(
    tree,
    insertAfter(childrenOf(tree, grandParentId), parentId, [id]),
    [id],
  );
  return {
    move: [
      {
        id,
        parentId: grandParentId,
        orderKey: keys.get(id)!,
        side: grandParentId === tree.rootId ? parent.side : null,
      },
      ...rekeyed,
    ],
    select: id,
    edit: false,
  };
}

/** Drag and drop. `null` for the root, an unknown target, the topic itself or one of its descendants. */
export function moveTo(tree: MindMapTree, id: string, target: MoveTarget): TreeEdit | null {
  const node = tree.nodes.get(id);
  if (!node || id === tree.rootId || !tree.nodes.has(target.parentId)) return null;
  if (target.parentId === id || isAncestor(tree, id, target.parentId)) return null;

  const siblings = childrenOf(tree, target.parentId).filter((sibling) => sibling !== id);
  const index = Math.max(0, Math.min(target.index, siblings.length));
  const { keys, rekeyed } = assignKeys(
    tree,
    insertAfter(siblings, siblings[index - 1] ?? null, [id]),
    [id],
  );
  const current = node.parentId === tree.rootId ? node.side : null;
  const side = sideFor(tree, target.parentId, target.side ?? current ?? lighterSide(tree, id));
  return {
    move: [{ id, parentId: target.parentId, orderKey: keys.get(id)!, side }, ...rekeyed],
    select: id,
    edit: false,
  };
}

/**
 * Selection after removing `removed`: next surviving sibling, else previous, else the parent. Root children prefer
 * a neighbour on their own side (as in `MAP`).
 */
function selectionAfterRemoval(
  tree: MindMapTree,
  id: string,
  removed: ReadonlySet<string>,
  layout?: MindMapLayoutKind,
): string {
  const parentId = parentOf(tree, id)!;
  const survives = (sibling: string) => !removed.has(sibling);
  const pick = (list: readonly string[]) => {
    const index = list.indexOf(id);
    return (
      list.slice(index + 1).find(survives) ?? list.slice(0, index).reverse().find(survives) ?? null
    );
  };
  return (
    pick(siblingGroup(tree, id, parentId, layout)) ?? pick(childrenOf(tree, parentId)) ?? parentId
  );
}

/** Removes topics with their subtrees. Only the topmost ids are listed; the root is never removed. */
export function removeTopics(
  tree: MindMapTree,
  ids: readonly string[],
  layout?: MindMapLayoutKind,
): TreeEdit {
  const wanted = new Set(ids.filter((id) => id !== tree.rootId && tree.nodes.has(id)));
  const topmost = [...wanted].filter((id) => {
    for (let current = parentOf(tree, id); current !== null; current = parentOf(tree, current)) {
      if (wanted.has(current)) return false;
    }
    return true;
  });
  if (topmost.length === 0) return noop(ids[0] ?? tree.rootId);
  return {
    remove: topmost,
    select: selectionAfterRemoval(tree, topmost[0]!, new Set(topmost), layout),
    edit: false,
  };
}

/** Removes `id` only: its children take its place at the parent, in order. No-op on the root. */
export function removeTopicKeepChildren(
  tree: MindMapTree,
  id: string,
  layout?: MindMapLayoutKind,
): TreeEdit {
  const node = tree.nodes.get(id);
  if (!node || id === tree.rootId || node.parentId === null) return noop(id);
  const children = childrenOf(tree, id);
  if (children.length === 0) return removeTopics(tree, [id], layout);

  const parentId = node.parentId;
  const siblings = childrenOf(tree, parentId);
  const others = siblings.filter((sibling) => sibling !== id);
  const afterId = siblings[siblings.indexOf(id) - 1] ?? null;
  const { keys, rekeyed } = assignKeys(tree, insertAfter(others, afterId, children), children);
  const side = parentId === tree.rootId ? (node.side ?? 'RIGHT') : null;
  return {
    move: [
      ...children.map((child) => ({ id: child, parentId, orderKey: keys.get(child)!, side })),
      ...rekeyed,
    ],
    remove: [id],
    select: children[0]!,
    edit: false,
  };
}
