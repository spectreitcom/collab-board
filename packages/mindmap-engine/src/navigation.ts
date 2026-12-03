import {
  childrenOf,
  componentRootOf,
  depthOf,
  isAncestor,
  isSummaryTopic,
  parentOf,
  rangesOf,
} from './tree.js';
import type { BoxDirection, MindMapLayoutResult, MindMapTree, TopicBox } from './types.js';

export type NavigationDirection = 'up' | 'down' | 'left' | 'right';

/** The box direction a key points at (`up` is never a growth direction; `INDENT` is handled apart). */
const GROWTH_OF: Record<NavigationDirection, BoxDirection | null> = {
  up: null,
  down: 'DOWN',
  left: 'LEFT',
  right: 'RIGHT',
};
/** The key that leads from a topic growing in this direction back to its parent. */
const BACK_KEY: Record<BoxDirection, NavigationDirection> = {
  RIGHT: 'left',
  LEFT: 'right',
  DOWN: 'up',
  INDENT: 'left',
};

const centreX = (box: TopicBox) => box.x + box.width / 2;
const centreY = (box: TopicBox) => box.y + box.height / 2;

/**
 * Arrow-key navigation that follows the layout. Away from the parent goes to the child (the middle-most one),
 * towards the parent goes to the parent, and the perpendicular keys go to the nearest topic on that side of the
 * current one (of the same level). The root's keys lead to its children on that side. In the indented `TREE`
 * layout, Up/Down go to the previous/next box vertically, Right to the first child and Left to the parent. Stays on
 * `from` when there is nowhere to go.
 *
 * Summaries: outwards from the last member of a summary (when it has no children that way) enters the summary topic;
 * back from the summary topic returns to that member. Summary topics are never perpendicular neighbours of ordinary
 * topics, and the perpendicular keys stay inside one tree (the main one or a floating one).
 */
export function navigate(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  from: string,
  dir: NavigationDirection,
): string {
  const box = layout.boxes.get(from);
  if (!box) return from;
  if (box.side === 'INDENT') return navigateIndented(tree, layout, from, box, dir) ?? from;
  if (from === tree.rootId) return middleMostChild(tree, layout, from, box, GROWTH_OF[dir]) ?? from;
  if (GROWTH_OF[dir] === box.side) {
    return (
      middleMostChild(tree, layout, from, box, box.side) ??
      summaryAfter(tree, layout, from, box) ??
      from
    );
  }
  if (dir === BACK_KEY[box.side]) return backFrom(tree, layout, from) ?? from;
  return nearestAcross(tree, layout, from, box, dir) ?? from;
}

/** The parent, or for a summary topic the last displayed member of its summary. */
function backFrom(tree: MindMapTree, layout: MindMapLayoutResult, from: string): string | null {
  if (!isSummaryTopic(tree, from)) return parentOf(tree, from);
  const range = tree.ranges.get(tree.nodes.get(from)!.summaryId!)!;
  const side = layout.boxes.get(from)!.side;
  const siblings = displayedSiblings(tree, layout, range.parentTopicId, side);
  const members = new Set(range.memberIds);
  for (let i = siblings.length - 1; i >= 0; i--) if (members.has(siblings[i]!)) return siblings[i]!;
  return range.parentTopicId;
}

/** Ordinary children of `parentId` laid out growing towards `side`, in order. */
function displayedSiblings(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  parentId: string,
  side: BoxDirection,
): string[] {
  return childrenOf(tree, parentId).filter((id) => layout.boxes.get(id)?.side === side);
}

/** The summary topic `from` is the last member of (the innermost summary when several end there). */
function summaryAfter(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  from: string,
  box: TopicBox,
): string | null {
  const parentId = parentOf(tree, from);
  if (parentId === null || isSummaryTopic(tree, from)) return null;
  const siblings = displayedSiblings(tree, layout, parentId, box.side);
  const index = siblings.indexOf(from);
  let best: string | null = null;
  let bestLength = Infinity;
  for (const rangeId of rangesOf(tree, parentId)) {
    const range = tree.ranges.get(rangeId)!;
    if (range.topicId === null || layout.boxes.get(range.topicId)?.side !== box.side) continue;
    const members = new Set(range.memberIds);
    let first = -1;
    let last = -1;
    siblings.forEach((id, i) => {
      if (!members.has(id)) return;
      if (first < 0) first = i;
      last = i;
    });
    if (last === index && last - first < bestLength) {
      best = range.topicId;
      bestLength = last - first;
    }
  }
  return best;
}

/** Whether `candidate` may be a spatial neighbour of `from`: same tree, and no summary topic for ordinary topics. */
function neighbourAllowed(tree: MindMapTree, from: string, candidate: string): boolean {
  if (isSummaryTopic(tree, candidate) && !isSummaryTopic(tree, from)) return false;
  return componentRootOf(tree, candidate) === componentRootOf(tree, from);
}

const centreOf = (box: TopicBox) => ({ x: centreX(box), y: centreY(box) });

/**
 * `Mod+Arrow`: the nearest floating topic whose centre lies in `dir` from `from`'s (from a floating subtree the
 * map's root counts too). Stays on `from` when there is none.
 */
export function navigateFloating(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  from: string,
  dir: NavigationDirection,
): string {
  const box = layout.boxes.get(from);
  if (!box) return from;
  const own = componentRootOf(tree, from);
  const origin = centreOf(box);
  let best = from;
  let bestDistance = Infinity;
  for (const id of [tree.rootId, ...tree.floating]) {
    const candidate = layout.boxes.get(id);
    if (id === own || !candidate) continue;
    const { x, y } = centreOf(candidate);
    const delta =
      dir === 'right'
        ? x - origin.x
        : dir === 'left'
          ? origin.x - x
          : dir === 'down'
            ? y - origin.y
            : origin.y - y;
    if (delta <= 0) continue;
    const distance = Math.hypot(x - origin.x, y - origin.y);
    if (distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}

function navigateIndented(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  from: string,
  box: TopicBox,
  dir: NavigationDirection,
): string | null {
  switch (dir) {
    case 'right':
      return (
        childrenOf(tree, from).find((id) => layout.boxes.has(id)) ??
        summaryAfter(tree, layout, from, box)
      );
    case 'left':
      return backFrom(tree, layout, from);
    case 'up':
    case 'down': {
      // Indented boxes never share a row, so the nearest top edge in that direction is the neighbour.
      const sign = dir === 'down' ? 1 : -1;
      let best: string | null = null;
      let bestDelta = Infinity;
      for (const [id, candidate] of layout.boxes) {
        if (!neighbourAllowed(tree, from, id)) continue;
        const delta = (candidate.y - box.y) * sign;
        if (delta > 0 && delta < bestDelta) {
          best = id;
          bestDelta = delta;
        }
      }
      return best;
    }
  }
}

/** The child on `side` whose centre is closest to the parent's centre across the growth axis. */
function middleMostChild(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  parentId: string,
  parent: TopicBox,
  side: BoxDirection | null,
): string | null {
  if (side === null) return null;
  const centre = side === 'DOWN' ? centreX(parent) : centreY(parent);
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const id of childrenOf(tree, parentId)) {
    const child = layout.boxes.get(id);
    if (!child || child.side !== side) continue;
    const distance = Math.abs((side === 'DOWN' ? centreX(child) : centreY(child)) - centre);
    if (distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Nearest box on the same growth side beyond `box` in `dir`, skipping the topic's own ancestors and descendants.
 * Topics of the same level win; otherwise the closest along the key's axis, then the closest across it.
 */
function nearestAcross(
  tree: MindMapTree,
  layout: MindMapLayoutResult,
  from: string,
  box: TopicBox,
  dir: NavigationDirection,
): string | null {
  const vertical = dir === 'up' || dir === 'down';
  const along = (b: TopicBox) => (vertical ? centreY(b) : centreX(b));
  const across = (b: TopicBox) => (vertical ? centreX(b) : centreY(b));
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;
  const depth = depthOf(tree, from);

  let best: string | null = null;
  let bestKey: readonly number[] = [Infinity];
  for (const [id, candidate] of layout.boxes) {
    if (id === from || candidate.side !== box.side) continue;
    if (!neighbourAllowed(tree, from, id)) continue;
    if (isAncestor(tree, id, from) || isAncestor(tree, from, id)) continue;
    const delta = (along(candidate) - along(box)) * sign;
    if (delta <= 0) continue;
    const key = [
      depthOf(tree, id) === depth ? 0 : 1,
      delta,
      Math.abs(across(candidate) - across(box)),
    ];
    if (compareKeys(key, bestKey) < 0) {
      best = id;
      bestKey = key;
    }
  }
  return best;
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}
