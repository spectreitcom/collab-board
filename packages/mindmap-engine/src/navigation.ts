import { childrenOf, depthOf, isAncestor, parentOf } from './tree.js';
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
  if (GROWTH_OF[dir] === box.side)
    return middleMostChild(tree, layout, from, box, box.side) ?? from;
  if (dir === BACK_KEY[box.side]) return parentOf(tree, from) ?? from;
  return nearestAcross(tree, layout, from, box, dir) ?? from;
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
      return childrenOf(tree, from).find((id) => layout.boxes.has(id)) ?? null;
    case 'left':
      return parentOf(tree, from);
    case 'up':
    case 'down': {
      // Indented boxes never share a row, so the nearest top edge in that direction is the neighbour.
      const sign = dir === 'down' ? 1 : -1;
      let best: string | null = null;
      let bestDelta = Infinity;
      for (const [id, candidate] of layout.boxes) {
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
