import { keyBetween, keysBetween } from './ordering.js';
import { childrenOf, isAncestor, isFloatingRoot, isSummaryTopic, parentOf } from './tree.js';
import type {
  MapPoint,
  MindMapLayoutKind,
  MindMapTree,
  RangeInput,
  RelationshipArrow,
  RelationshipInput,
  TopicContent,
  TopicSide,
} from './types.js';

/** A new topic. Titles of new topics are empty; the UI starts editing it (`TreeEdit.edit`). */
export interface TreeEditAdd {
  readonly id: string;
  /** `null` for a new floating topic (`floatingPosition` set). */
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  readonly title: string;
  /** Set on a new summary topic. */
  readonly summaryId?: string;
  /** Set on a new floating topic: its centre, relative to the root's centre. */
  readonly floatingPosition?: MapPoint;
  /** Content of a pasted topic; new topics without it are empty. */
  readonly content?: TopicContent;
}

export interface TreeEditMove {
  readonly id: string;
  /** `null` detaches the topic into a floating topic (`floatingPosition` set). */
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  /** Present when it changes: the position of a detached topic, `null` for a floating topic being attached. */
  readonly floatingPosition?: MapPoint | null;
}

/** Ranges (boundaries, summaries) or relationships created or removed by an edit. */
export interface TreeEditList<T> {
  readonly add?: readonly T[];
  readonly remove?: readonly string[];
}

/** A boundary or summary created by an edit; pasted boundaries carry their title (default empty). */
export interface TreeEditRange extends RangeInput {
  readonly title?: string;
}

/** A relationship created by an edit; pasted ones carry label and arrows (defaults: empty, `NONE` → `ARROW`). */
export interface TreeEditRelationship extends RelationshipInput {
  readonly label?: string;
  readonly startArrow?: RelationshipArrow;
  readonly endArrow?: RelationshipArrow;
}

/** The result of a structure edit: what the web store applies, then selects. Pure data; the server is not asked. */
export interface TreeEdit {
  readonly add?: readonly TreeEditAdd[];
  readonly move?: readonly TreeEditMove[];
  readonly remove?: readonly string[];
  readonly ranges?: TreeEditList<TreeEditRange>;
  readonly relationships?: TreeEditList<TreeEditRelationship>;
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
  if (isSummaryTopic(tree, id)) return noop(id);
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
  if (id === tree.rootId || node.parentId === null || isSummaryTopic(tree, id)) return noop(id);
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
  if (parentId === null || isSummaryTopic(tree, id)) return noop(id);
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
  if (parentId === null || isSummaryTopic(tree, id)) return noop(id);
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

/**
 * `id` becomes the sibling after its parent. No-op for the root, root children, children of floating topics and
 * summary topics.
 */
export function outdent(tree: MindMapTree, id: string): TreeEdit {
  const parentId = parentOf(tree, id);
  if (parentId === null || parentId === tree.rootId || isSummaryTopic(tree, id)) return noop(id);
  const parent = tree.nodes.get(parentId)!;
  const grandParentId = parent.parentId;
  if (grandParentId === null) return noop(id);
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

/**
 * Drag and drop. `null` for the root, a summary topic, an unknown target, the topic itself or one of its
 * descendants. A floating topic moved under a parent is attached (its position cleared).
 */
export function moveTo(tree: MindMapTree, id: string, target: MoveTarget): TreeEdit | null {
  const node = tree.nodes.get(id);
  if (!node || id === tree.rootId || !tree.nodes.has(target.parentId)) return null;
  if (isSummaryTopic(tree, id)) return null;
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
  const attached = node.parentId === null ? { floatingPosition: null } : {};
  return {
    move: [
      { id, parentId: target.parentId, orderKey: keys.get(id)!, side, ...attached },
      ...rekeyed,
    ],
    select: id,
    edit: false,
  };
}

/**
 * Turns an attached topic (with its subtree) into a floating topic centred at `position` (relative to the root's
 * centre). `null` for the root, summary topics, floating topics and unknown ids.
 */
export function detach(tree: MindMapTree, id: string, position: MapPoint): TreeEdit | null {
  const node = tree.nodes.get(id);
  if (!node || id === tree.rootId || node.parentId === null || isSummaryTopic(tree, id))
    return null;
  return {
    move: [{ id, parentId: null, orderKey: node.orderKey, side: null, floatingPosition: position }],
    select: id,
    edit: false,
  };
}

/** Attaches a floating topic under `parentId` at `index` (see `moveTo`). `null` for other topics and cycles. */
export function attach(
  tree: MindMapTree,
  id: string,
  parentId: string,
  index: number,
): TreeEdit | null {
  if (!isFloatingRoot(tree, id)) return null;
  return moveTo(tree, id, { parentId, index });
}

/** A new, empty floating topic centred at `position` (relative to the root's centre), ordered after the others. */
export function addFloating(tree: MindMapTree, newId: string, position: MapPoint): TreeEdit {
  const last = tree.floating.at(-1);
  return {
    add: [
      {
        id: newId,
        parentId: null,
        orderKey: keyBetween(orderKeyOf(tree, last), null),
        side: null,
        title: '',
        floatingPosition: { x: position.x, y: position.y },
      },
    ],
    select: newId,
    edit: true,
  };
}

/** Moves a floating topic (with its subtree) to `position`. `null` for every other topic and for its own position. */
export function moveFloating(tree: MindMapTree, id: string, position: MapPoint): TreeEdit | null {
  if (!isFloatingRoot(tree, id)) return null;
  const node = tree.nodes.get(id)!;
  const current = node.floatingPosition;
  // Dropped back where it was: nothing to change.
  if (current && current.x === position.x && current.y === position.y) return null;
  return {
    move: [{ id, parentId: null, orderKey: node.orderKey, side: null, floatingPosition: position }],
    select: id,
    edit: false,
  };
}

/** Members a range may have (`MAX_RANGE_MEMBERS` of `@board/contracts`). */
export const MAX_RANGE_MEMBERS = 500;

/**
 * The selected siblings' span: the ordinary children of their one parent from the first to the last selected.
 * `null` unless every id is an ordinary child of the same parent, when the span exceeds the range limit, or in `MAP`
 * (the default) when the selection holds root children of both sides.
 */
function selectedSpan(
  tree: MindMapTree,
  selection: readonly string[],
  layout: MindMapLayoutKind | undefined,
): { parentId: string; memberIds: string[] } | null {
  const first = selection[0];
  if (first === undefined) return null;
  const parentId = parentOf(tree, first);
  if (parentId === null) return null;
  if (parentId === tree.rootId && (layout === undefined || layout === 'MAP')) {
    // A range in `MAP` stays on one side of the root.
    const side = (id: string) => tree.nodes.get(id)?.side ?? 'RIGHT';
    if (selection.some((id) => side(id) !== side(first))) return null;
  }
  const siblings = childrenOf(tree, parentId);
  let start = Infinity;
  let end = -1;
  for (const id of selection) {
    const index = siblings.indexOf(id);
    if (index < 0) return null; // another parent, a summary topic or unknown
    start = Math.min(start, index);
    end = Math.max(end, index);
  }
  if (end - start + 1 > MAX_RANGE_MEMBERS) return null;
  return { parentId, memberIds: siblings.slice(start, end + 1) };
}

/**
 * A boundary around the selected siblings' span. `null` unless they are siblings of one parent (on one side of the
 * root in `MAP`).
 */
export function addBoundary(
  tree: MindMapTree,
  selection: readonly string[],
  newId: string,
  layout?: MindMapLayoutKind,
): TreeEdit | null {
  const span = selectedSpan(tree, selection, layout);
  if (!span) return null;
  return {
    ranges: {
      add: [
        { id: newId, kind: 'BOUNDARY', parentTopicId: span.parentId, memberIds: span.memberIds },
      ],
    },
    select: selection[0]!,
    edit: false,
  };
}

/**
 * A summary over the selected siblings' span, with its (empty) summary topic, which the UI starts editing. `null`
 * unless they are siblings of one parent (on one side of the root in `MAP`).
 */
export function addSummary(
  tree: MindMapTree,
  selection: readonly string[],
  newId: string,
  newTopicId: string,
  layout?: MindMapLayoutKind,
): TreeEdit | null {
  const span = selectedSpan(tree, selection, layout);
  if (!span) return null;
  const { parentId, memberIds } = span;
  return {
    add: [
      {
        id: newTopicId,
        parentId,
        // Summary topics are not ordered among the children; any valid key will do.
        orderKey: keyBetween(null, null),
        side: parentId === tree.rootId ? (tree.nodes.get(memberIds[0]!)!.side ?? 'RIGHT') : null,
        title: '',
        summaryId: newId,
      },
    ],
    ranges: {
      add: [
        { id: newId, kind: 'SUMMARY', parentTopicId: parentId, memberIds, topicId: newTopicId },
      ],
    },
    select: newTopicId,
    edit: true,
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
  const parentId = parentOf(tree, id);
  if (parentId === null) return tree.rootId; // a floating topic
  if (isSummaryTopic(tree, id)) return parentId;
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
  if (!node || id === tree.rootId || node.parentId === null || isSummaryTopic(tree, id))
    return noop(id);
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
