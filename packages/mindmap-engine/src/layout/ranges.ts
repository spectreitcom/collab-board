import { childrenOf, rangesOf, summaryTopicsOf } from '../tree.js';
import type {
  BoundaryGeometry,
  MindMapTree,
  Rect,
  SummaryGeometry,
  TopicBox,
  TopicSide,
  TreeRange,
} from '../types.js';
import { type SubtreeShape, stackShapes } from './logic.js';

/**
 * Boundaries and summaries ("ranges") over sibling topics.
 *
 * A range covers the span `min..max` of its known members among the parent's ordinary children: the server keeps
 * members contiguous, but locally (before it answers) they may not be, and unknown ids are ignored. In `MAP`, a range
 * over root children covers only the side of its first member.
 */

/** Distance from the widest member subtree to the summary topic along the main axis; the bracket sits inside it. */
export const BRACKET_GAP = 24;
/** Padding between a boundary and the member subtrees. */
export const BOUNDARY_PADDING = 8;

/** A summary as it is stacked: the span of children it covers and the summary topic's subtree shape. */
export interface SummaryBand {
  readonly start: number;
  readonly end: number;
  readonly shape: SubtreeShape;
}

/** Index span of the known members within `siblings`, or `null` when none is among them. */
export function spanIn(
  siblings: readonly string[],
  memberIds: readonly string[],
): { start: number; end: number } | null {
  const members = new Set(memberIds);
  let start = -1;
  let end = -1;
  siblings.forEach((id, i) => {
    if (!members.has(id)) return;
    if (start < 0) start = i;
    end = i;
  });
  return start < 0 ? null : { start, end };
}

/** Side of a range over the root's children in `MAP`: the side of its first member (`null` without a known one). */
export function rootRangeSide(tree: MindMapTree, range: TreeRange): TopicSide | null {
  const siblings = childrenOf(tree, range.parentTopicId);
  const span = spanIn(siblings, range.memberIds);
  return span === null ? null : (tree.nodes.get(siblings[span.start]!)!.side ?? 'RIGHT');
}

/** The siblings a range spans part of (see the file comment). */
function rangeSiblings(tree: MindMapTree, range: TreeRange, splitRoot: boolean): readonly string[] {
  const siblings = childrenOf(tree, range.parentTopicId);
  if (!splitRoot || range.parentTopicId !== tree.rootId) return siblings;
  const side = rootRangeSide(tree, range);
  return siblings.filter((id) => (tree.nodes.get(id)!.side ?? 'RIGHT') === side);
}

/**
 * Summary bands of `parentId` stacked among `siblings` (its children, or one side of the `MAP` root's). Summaries
 * without a summary topic, without a known member among `siblings` or not `accept`ed are left out.
 */
export function summaryBandsOf(
  tree: MindMapTree,
  parentId: string,
  siblings: readonly string[],
  shapeOf: (topicId: string) => SubtreeShape,
  accept: (range: TreeRange) => boolean = () => true,
): SummaryBand[] {
  const bands: SummaryBand[] = [];
  for (const rangeId of rangesOf(tree, parentId)) {
    const range = tree.ranges.get(rangeId)!;
    if (range.kind !== 'SUMMARY' || range.topicId === null || !accept(range)) continue;
    const span = spanIn(siblings, range.memberIds);
    if (span) bands.push({ ...span, shape: shapeOf(range.topicId) });
  }
  return bands;
}

export interface StackedBands {
  /** Total size along the cross axis. */
  readonly span: number;
  /** Band start of each child, then of each summary (in the given order), along the cross axis. */
  readonly offsets: number[];
  /** Distance along the main axis past where ordinary children start: 0 for children, more for summaries. */
  readonly mains: number[];
  /** How far the stacked subtrees reach along the main axis, measured from where ordinary children start. */
  readonly reach: number;
}

/**
 * Stacks sibling bands along the cross axis, with summaries. Overlapping summary spans form one cluster that is
 * stacked as a single band: its size is the larger of the members' total and the largest summary subtree, with the
 * members centred in it. Each summary topic is centred on its span (kept inside the cluster band) and placed
 * `BRACKET_GAP` past everything before it on the main axis — the members, then the cluster's inner (shorter)
 * summaries — so no two subtrees of a cluster overlap.
 */
export function stackBands(
  children: readonly SubtreeShape[],
  summaries: readonly SummaryBand[],
  gap: number,
): StackedBands {
  const count = children.length;
  const offsets = new Array<number>(count + summaries.length).fill(0);
  const mains = new Array<number>(count + summaries.length).fill(0);

  const clusters: Array<{ start: number; end: number; summaries: number[] }> = [];
  const byStart = summaries
    .map((_, i) => i)
    .sort((a, b) => summaries[a]!.start - summaries[b]!.start);
  for (const i of byStart) {
    const { start, end } = summaries[i]!;
    const last = clusters.at(-1);
    if (last && start <= last.end) {
      last.end = Math.max(last.end, end);
      last.summaries.push(i);
    } else {
      clusters.push({ start, end, summaries: [i] });
    }
  }

  let position = 0;
  let reach = 0;
  let next = 0;
  for (let i = 0; i < count;) {
    if (i > 0) position += gap;
    const cluster = clusters[next];
    if (cluster?.start !== i) {
      offsets[i] = position;
      position += children[i]!.extent;
      reach = Math.max(reach, children[i]!.reach);
      i++;
      continue;
    }
    next++;
    const members = children.slice(cluster.start, cluster.end + 1);
    const stacked = stackShapes(members, gap);
    let block = stacked.span;
    for (const k of cluster.summaries) block = Math.max(block, summaries[k]!.shape.extent);
    const membersStart = position + (block - stacked.span) / 2;
    let main = 0;
    members.forEach((member, k) => {
      offsets[cluster.start + k] = membersStart + stacked.offsets[k]!;
      main = Math.max(main, member.reach);
    });
    // Inner summaries first: shorter spans, then by position.
    const tiers = [...cluster.summaries].sort(
      (a, b) =>
        summaries[a]!.end - summaries[a]!.start - (summaries[b]!.end - summaries[b]!.start) ||
        summaries[a]!.start - summaries[b]!.start ||
        a - b,
    );
    for (const k of tiers) {
      const { start, end, shape } = summaries[k]!;
      const centre = (offsets[start]! + offsets[end]! + children[end]!.extent) / 2;
      const band = centre - (shape.offset + shape.cross / 2);
      offsets[count + k] = Math.min(Math.max(band, position), position + block - shape.extent);
      mains[count + k] = main + BRACKET_GAP;
      main = mains[count + k]! + shape.reach;
    }
    reach = Math.max(reach, main);
    position += block;
    i = cluster.end + 1;
  }
  return { span: position, offsets, mains, reach };
}

function union(a: Rect | undefined, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Bracket polyline from the members' span (`start..end` across) to the summary topic `box`. */
function bracketOf(box: TopicBox, start: number, end: number): number[] {
  const across = box.side !== 'DOWN';
  const sign = box.side === 'LEFT' ? -1 : 1;
  const near = box.side === 'LEFT' ? box.x + box.width : box.side === 'DOWN' ? box.y : box.x;
  const centre = across ? box.y + box.height / 2 : box.x + box.width / 2;
  const tipAt = Math.min(Math.max(centre, start), end);
  const arm = near - sign * 18;
  const spine = near - sign * 12;
  const tip = near - sign * 6;
  const points: Array<[number, number]> = [
    [arm, start],
    [spine, start],
    [spine, tipAt],
    [tip, tipAt],
    [spine, tipAt],
    [spine, end],
    [arm, end],
  ];
  return points.flatMap(([main, cross]) => (across ? [main, cross] : [cross, main]));
}

/** `rect` grown by `padding` on every side. */
function padded(rect: Rect, padding: number): Rect {
  return {
    x: rect.x - padding,
    y: rect.y - padding,
    width: rect.width + 2 * padding,
    height: rect.height + 2 * padding,
  };
}

/**
 * Boundary rectangles and summary brackets of the laid-out ranges, in one bottom-up pass over the boxes (only when
 * the tree has ranges). A subtree's bounds include the boundaries inside it, so an outer boundary always grows over
 * the inner ones: those of ranges inside its members' subtrees and those of the same parent with a span inside its
 * own. Their outlines never share an edge.
 */
export function rangeGeometry(
  tree: MindMapTree,
  boxes: ReadonlyMap<string, TopicBox>,
  splitRoot: boolean,
): { boundaries: BoundaryGeometry[]; summaries: SummaryGeometry[] } {
  const boundaries: BoundaryGeometry[] = [];
  const summaries: SummaryGeometry[] = [];
  if (tree.ranges.size === 0) return { boundaries, summaries };

  // Pre-order over every laid-out topic (summary topics included); walked backwards, children come first.
  const order: string[] = [];
  const stack = [tree.rootId, ...tree.floating];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (!boxes.has(id)) continue;
    order.push(id);
    stack.push(...childrenOf(tree, id), ...summaryTopicsOf(tree, id));
  }

  /** Bounds of each laid-out topic's subtree, the boundaries inside it included. */
  const bounds = new Map<string, Rect>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i]!;
    let rect: Rect = boxes.get(id)!;
    for (const child of [...childrenOf(tree, id), ...summaryTopicsOf(tree, id)]) {
      const below = bounds.get(child);
      if (below) rect = union(rect, below);
    }
    const own = rangesOf(tree, id);
    if (own.length > 0) {
      for (const boundary of rangesAt(tree, own, bounds, boxes, splitRoot, summaries)) {
        boundaries.push(boundary);
        rect = union(rect, boundary.rect);
      }
    }
    bounds.set(id, rect);
  }
  return { boundaries, summaries };
}

/**
 * Geometry of the ranges of one parent (`bounds` holds its children's subtrees). Pushes the summary brackets and
 * returns the boundaries, inner (shorter) spans first.
 */
function rangesAt(
  tree: MindMapTree,
  rangeIds: readonly string[],
  bounds: ReadonlyMap<string, Rect>,
  boxes: ReadonlyMap<string, TopicBox>,
  splitRoot: boolean,
  summaries: SummaryGeometry[],
): BoundaryGeometry[] {
  const spans: Array<{
    range: TreeRange;
    siblings: readonly string[];
    start: number;
    end: number;
    members: Rect;
  }> = [];
  for (const rangeId of rangeIds) {
    const range = tree.ranges.get(rangeId)!;
    const siblings = rangeSiblings(tree, range, splitRoot);
    const span = spanIn(siblings, range.memberIds);
    if (!span) continue;
    let members: Rect | undefined;
    for (let i = span.start; i <= span.end; i++) {
      const rect = bounds.get(siblings[i]!);
      if (rect) members = union(members, rect);
    }
    if (members) spans.push({ range, siblings, ...span, members });
  }

  const boundaries: Array<{ geometry: BoundaryGeometry; at: (typeof spans)[number] }> = [];
  const inner = spans
    .filter((span) => span.range.kind === 'BOUNDARY')
    .sort((a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start);
  for (const span of inner) {
    let rect = span.members;
    for (const done of boundaries) {
      // An earlier (not longer) boundary whose first and last members lie inside this span.
      const first = span.siblings.indexOf(done.at.siblings[done.at.start]!);
      const last = span.siblings.indexOf(done.at.siblings[done.at.end]!);
      if (first >= span.start && last >= 0 && last <= span.end)
        rect = union(rect, done.geometry.rect);
    }
    rect = padded(rect, BOUNDARY_PADDING);
    boundaries.push({
      geometry: { id: span.range.id, rect, titleAnchor: { x: rect.x + rect.width / 2, y: rect.y } },
      at: span,
    });
  }

  for (const { range, members } of spans) {
    if (range.kind !== 'SUMMARY') continue;
    const box = range.topicId === null ? undefined : boxes.get(range.topicId);
    if (!box) continue;
    const [start, end] =
      box.side === 'DOWN'
        ? [members.x, members.x + members.width]
        : [members.y, members.y + members.height];
    summaries.push({ id: range.id, bracket: bracketOf(box, start, end) });
  }
  return boundaries.map((boundary) => boundary.geometry);
}
