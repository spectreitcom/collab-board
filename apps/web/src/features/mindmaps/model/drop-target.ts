import {
  childrenOf,
  isAncestor,
  isFloatingRoot,
  isSummaryTopic,
  type MindMapLayoutKind,
  type MindMapLayoutResult,
  type MindMapTree,
  type MoveTarget,
  parentOf,
  type Rect,
  type TopicBox,
} from '@board/mindmap-engine';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type DropIndicator =
  | { readonly kind: 'child'; readonly rect: Rect }
  /** A line along the edge of the topic the dragged one goes before or after: `[x1, y1, x2, y2]`. */
  | { readonly kind: 'line'; readonly points: readonly [number, number, number, number] };

export interface DropTarget {
  readonly target: MoveTarget;
  readonly indicator: DropIndicator;
}

export interface DropQuery {
  /** The full (unfolded) tree: a folded topic still has its children. */
  readonly tree: MindMapTree;
  /** Layout of the visible tree. */
  readonly layout: MindMapLayoutResult;
  readonly kind: MindMapLayoutKind;
  readonly dragged: string;
  /** Pointer in world coordinates. */
  readonly point: Point;
  /** Farther than this from every topic (world units), there is no target and the drop snaps back. */
  readonly maxDistance: number;
}

/** Farther than this (screen px) from every box, a dropped topic detaches into a floating topic (spec MM3). */
export const DETACH_DISTANCE = 80;

/** A drop on empty space: an attached topic detaches, a floating topic moves (centred at `position`). */
export interface FreeDrop {
  readonly kind: 'detach' | 'move';
  /** The dropped box's centre, relative to the root's centre (`floatingPosition`). */
  readonly position: Point;
}

export interface FreeDropQuery {
  readonly tree: MindMapTree;
  readonly layout: MindMapLayoutResult;
  readonly dragged: string;
  /** Pointer in world coordinates. */
  readonly point: Point;
  /** Centre of the dragged box where it would land (world). */
  readonly centre: Point;
  /**
   * Within this of any box (world units) it is not a free drop: the dragged subtree's own boxes count when detaching an
   * attached topic, not when moving a floating one.
   */
  readonly minDistance: number;
}

/** Share of a box (along the sibling axis) at each end that means "before" / "after" instead of "child". */
const EDGE = 0.25;

function distanceTo(box: Rect, point: Point): number {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

/**
 * Where a dragged topic would land (spec "drag a topic onto another to reparent or between siblings to reorder"):
 * the nearest topic outside the dragged subtree is the target; the pointer near its leading or trailing edge (along
 * the axis its siblings are stacked on) places the topic before or after it, anywhere else makes it the last child.
 * The central topic only takes children; in the `MAP` layout the side follows the half the pointer is on.
 */
export function findDropTarget(query: DropQuery): DropTarget | null {
  const { tree, layout, kind, dragged, point } = query;
  let nearest: { id: string; box: TopicBox; distance: number } | null = null;
  for (const [id, box] of layout.boxes) {
    const distance = distanceTo(box, point);
    if (id === dragged || isAncestor(tree, dragged, id)) {
      // Over the dragged subtree (its own place, or a descendant): no target, the topic snaps back.
      if (distance === 0) return null;
      continue;
    }
    if (distance <= query.maxDistance && (!nearest || distance < nearest.distance)) {
      nearest = { id, box, distance };
    }
  }
  if (!nearest) return null;

  const { id, box } = nearest;
  const parentId = parentOf(tree, id);
  const stackedHorizontally = box.side === 'DOWN';
  const t = stackedHorizontally ? (point.x - box.x) / box.width : (point.y - box.y) / box.height;
  // Floating and summary topics are not ordered among siblings: they only take children.
  const position =
    parentId === null || isSummaryTopic(tree, id)
      ? 'child'
      : t < EDGE
        ? 'before'
        : t > 1 - EDGE
          ? 'after'
          : 'child';

  if (position === 'child') {
    const index = childrenOf(tree, id).filter((child) => child !== dragged).length;
    const side =
      kind === 'MAP' && id === tree.rootId
        ? point.x < box.x + box.width / 2
          ? 'LEFT'
          : 'RIGHT'
        : undefined;
    return {
      target: { parentId: id, index, ...(side && { side }) },
      indicator: { kind: 'child', rect: box },
    };
  }

  const siblings = childrenOf(tree, parentId!).filter((sibling) => sibling !== dragged);
  const index = siblings.indexOf(id) + (position === 'after' ? 1 : 0);
  const side =
    kind === 'MAP' && parentId === tree.rootId && (box.side === 'LEFT' || box.side === 'RIGHT')
      ? box.side
      : undefined;
  return {
    target: { parentId: parentId!, index, ...(side && { side }) },
    indicator: { kind: 'line', points: edgeLine(box, position, stackedHorizontally) },
  };
}

/**
 * A drop on empty space (spec MM3): more than `minDistance` from every box (the dragged subtree's own boxes included),
 * an attached topic detaches into a floating topic. A floating topic moves when it is more than `minDistance` from
 * every box outside its own subtree, so it can be nudged by any distance. `null` near any (other) box, for the root and
 * for summary topics.
 */
export function findFreeDrop(query: FreeDropQuery): FreeDrop | null {
  const { tree, layout, dragged, point, centre } = query;
  const root = layout.boxes.get(tree.rootId);
  if (!root || dragged === tree.rootId || isSummaryTopic(tree, dragged)) return null;
  const floating = isFloatingRoot(tree, dragged);
  for (const [id, box] of layout.boxes) {
    // A floating topic moves by any distance (its own subtree is where it comes from); detaching needs room.
    if (floating && (id === dragged || isAncestor(tree, dragged, id))) continue;
    if (distanceTo(box, point) <= query.minDistance) return null;
  }
  return {
    kind: floating ? 'move' : 'detach',
    position: { x: centre.x - (root.x + root.width / 2), y: centre.y - (root.y + root.height / 2) },
  };
}

/** Line just outside the box's leading or trailing edge. */
function edgeLine(
  box: Rect,
  position: 'before' | 'after',
  stackedHorizontally: boolean,
): [number, number, number, number] {
  const gap = 4;
  if (stackedHorizontally) {
    const x = position === 'before' ? box.x - gap : box.x + box.width + gap;
    return [x, box.y, x, box.y + box.height];
  }
  const y = position === 'before' ? box.y - gap : box.y + box.height + gap;
  return [box.x, y, box.x + box.width, y];
}
