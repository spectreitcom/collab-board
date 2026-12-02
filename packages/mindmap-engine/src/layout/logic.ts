import { childrenOf } from '../tree.js';
import type { BoxDirection, MindMapTree, TopicBox } from '../types.js';

/**
 * Tidy-tree core shared by every layout. A subtree is laid out once, bottom-up, in abstract coordinates:
 * - the *main* axis is the direction children grow in (x for logic charts, y for org charts),
 * - the *cross* axis is the one siblings stack along.
 * Each subtree occupies a band on the cross axis whose extent is the sum of its children's extents plus the sibling
 * gaps (or the topic's own size, if larger), and the topic is centred on its children's span. Sibling bands never
 * intersect and children always start past their parent on the main axis, so boxes cannot overlap.
 *
 * Shapes are memoised on a content key (id, sizes, child shapes), so after an edit only the dirty path to the root
 * is recomputed. Placement (abstract → boxes) is a cheap top-down pass.
 */

/** `HORIZONTAL`: children grow along x (logic chart, map). `VERTICAL`: children grow along y (org chart). */
export type GrowthAxis = 'HORIZONTAL' | 'VERTICAL';

/**
 * How a subtree is shaped: a tidy tree growing along an axis, or `INDENTED` (the `TREE` layout): main = x,
 * cross = y, the children's bands stacked after the topic itself instead of centred beside it.
 */
export type ShapeMode = GrowthAxis | 'INDENTED';

/** Directions of the tidy-tree layouts (`INDENT` is placed by `layoutTree`). */
export type TidyDirection = Exclude<BoxDirection, 'INDENT'>;

export interface Gaps {
  /** Between sibling bands on the cross axis. */
  readonly sibling: number;
  /** Between a topic and its children on the main axis. */
  readonly level: number;
}

/** The laid-out shape of a subtree, independent of where it ends up. */
export interface SubtreeShape {
  readonly id: string;
  /** Topic size along the main axis. */
  readonly main: number;
  /** Topic size along the cross axis. */
  readonly cross: number;
  /** Band size of the whole subtree along the cross axis. */
  readonly extent: number;
  /** Where the topic starts inside the band. */
  readonly offset: number;
  readonly children: readonly SubtreeShape[];
  /** Where each child's band starts inside this band. */
  readonly childOffsets: readonly number[];
  /** Cache identity; parents key on it. */
  readonly serial: number;
}

/**
 * Two-generation memo: entries used by the latest layout survive `commit()`, everything else is dropped, so memory
 * stays proportional to one map. Laying out several maps alternately stays correct, just with fewer hits.
 */
export class ShapeCache {
  private previous = new Map<string, SubtreeShape>();
  private current = new Map<string, SubtreeShape>();
  private serial = 0;

  lookup(key: string, build: (serial: number) => SubtreeShape): SubtreeShape {
    let shape = this.current.get(key) ?? this.previous.get(key);
    if (!shape) shape = build(this.serial++);
    this.current.set(key, shape);
    return shape;
  }

  /** Ends a layout pass. */
  commit(): void {
    this.previous = this.current;
    this.current = new Map();
  }
}

/** Stacks bands along the cross axis in order. */
export function stackShapes(
  shapes: readonly SubtreeShape[],
  gap: number,
): { span: number; offsets: number[] } {
  const offsets: number[] = [];
  let span = 0;
  for (const shape of shapes) {
    if (offsets.length > 0) span += gap;
    offsets.push(span);
    span += shape.extent;
  }
  return { span, offsets };
}

/** Shape of the subtree under `rootId`. Iterative (post-order), so depth is unbounded. */
export function shapeSubtree(
  tree: MindMapTree,
  rootId: string,
  mode: ShapeMode,
  siblingGap: number,
  cache: ShapeCache,
): SubtreeShape {
  // Pre-order: every topic precedes its descendants, so walking it backwards visits children first.
  const order: string[] = [];
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    order.push(id);
    stack.push(...childrenOf(tree, id));
  }

  const prefix = `${mode}:${siblingGap}`;
  const build = mode === 'INDENTED' ? buildIndentedShape : buildShape;
  const shapes = new Map<string, SubtreeShape>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i]!;
    const node = tree.nodes.get(id)!;
    const main = mode === 'VERTICAL' ? node.height : node.width;
    const cross = mode === 'VERTICAL' ? node.width : node.height;
    const children = childrenOf(tree, id).map((child) => shapes.get(child)!);
    const key = `${prefix}|${id}|${main}|${cross}|${children.map((child) => child.serial).join(',')}`;
    shapes.set(
      id,
      cache.lookup(key, (serial) => build(id, main, cross, children, siblingGap, serial)),
    );
  }
  return shapes.get(rootId)!;
}

function buildShape(
  id: string,
  main: number,
  cross: number,
  children: readonly SubtreeShape[],
  siblingGap: number,
  serial: number,
): SubtreeShape {
  if (children.length === 0) {
    return { id, main, cross, extent: cross, offset: 0, children, childOffsets: [], serial };
  }
  const { span, offsets } = stackShapes(children, siblingGap);
  const extent = Math.max(cross, span);
  const childStart = (extent - span) / 2;
  return {
    id,
    main,
    cross,
    extent,
    offset: (extent - cross) / 2,
    children,
    childOffsets: offsets.map((offset) => offset + childStart),
    serial,
  };
}

/** Indented: the topic at the top of its band, each child's band after it (and the previous child), gap first. */
function buildIndentedShape(
  id: string,
  main: number,
  cross: number,
  children: readonly SubtreeShape[],
  siblingGap: number,
  serial: number,
): SubtreeShape {
  if (children.length === 0) {
    return { id, main, cross, extent: cross, offset: 0, children, childOffsets: [], serial };
  }
  const { span, offsets } = stackShapes(children, siblingGap);
  const childStart = cross + siblingGap;
  return {
    id,
    main,
    cross,
    extent: childStart + span,
    offset: 0,
    children,
    childOffsets: offsets.map((offset) => offset + childStart),
    serial,
  };
}

/**
 * Writes the boxes of a shaped subtree. `mainStart` is the distance of the topic's near edge from the origin along
 * the growth direction; `bandStart` is where its band starts on the cross axis.
 */
export function placeSubtree(
  shape: SubtreeShape,
  mainStart: number,
  bandStart: number,
  direction: TidyDirection,
  levelGap: number,
  out: Map<string, TopicBox>,
): void {
  const stack: Array<{ shape: SubtreeShape; main: number; band: number }> = [
    { shape, main: mainStart, band: bandStart },
  ];
  while (stack.length > 0) {
    const { shape: current, main, band } = stack.pop()!;
    out.set(current.id, toBox(current, main, band + current.offset, direction));
    const childMain = main + current.main + levelGap;
    // Reverse push keeps the output in pre-order, siblings in order.
    for (let i = current.children.length - 1; i >= 0; i--) {
      stack.push({
        shape: current.children[i]!,
        main: childMain,
        band: band + current.childOffsets[i]!,
      });
    }
  }
}

function toBox(
  shape: SubtreeShape,
  main: number,
  cross: number,
  direction: TidyDirection,
): TopicBox {
  switch (direction) {
    case 'RIGHT':
      return { x: main, y: cross, width: shape.main, height: shape.cross, side: direction };
    case 'LEFT':
      // Mirrored on x: the main coordinate grows leftwards from the origin.
      return {
        x: -main - shape.main,
        y: cross,
        width: shape.main,
        height: shape.cross,
        side: direction,
      };
    case 'DOWN':
      return { x: cross, y: main, width: shape.cross, height: shape.main, side: direction };
  }
}

/** Logic chart (right): one tidy tree growing right, the root centred at the origin. */
export function layoutLogicRight(
  tree: MindMapTree,
  gaps: Gaps,
  cache: ShapeCache,
): Map<string, TopicBox> {
  return layoutSingleTree(tree, 'HORIZONTAL', 'RIGHT', gaps, cache);
}

/** Logic chart (left): `LOGIC_RIGHT` mirrored on x. */
export function layoutLogicLeft(
  tree: MindMapTree,
  gaps: Gaps,
  cache: ShapeCache,
): Map<string, TopicBox> {
  return layoutSingleTree(tree, 'HORIZONTAL', 'LEFT', gaps, cache);
}

/** One tidy tree from the root, translated so the root's centre is at the origin. */
export function layoutSingleTree(
  tree: MindMapTree,
  axis: GrowthAxis,
  direction: TidyDirection,
  gaps: Gaps,
  cache: ShapeCache,
): Map<string, TopicBox> {
  const shape = shapeSubtree(tree, tree.rootId, axis, gaps.sibling, cache);
  const boxes = new Map<string, TopicBox>();
  placeSubtree(
    shape,
    -shape.main / 2,
    -(shape.offset + shape.cross / 2),
    direction,
    gaps.level,
    boxes,
  );
  return boxes;
}
