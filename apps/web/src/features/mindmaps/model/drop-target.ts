import {
  childrenOf,
  isAncestor,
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
    if (id === dragged || isAncestor(tree, dragged, id)) continue;
    const distance = distanceTo(box, point);
    if (distance <= query.maxDistance && (!nearest || distance < nearest.distance)) {
      nearest = { id, box, distance };
    }
  }
  if (!nearest) return null;

  const { id, box } = nearest;
  const parentId = parentOf(tree, id);
  const stackedHorizontally = box.side === 'DOWN';
  const t = stackedHorizontally ? (point.x - box.x) / box.width : (point.y - box.y) / box.height;
  const position =
    parentId === null ? 'child' : t < EDGE ? 'before' : t > 1 - EDGE ? 'after' : 'child';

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
