import type {
  BoundaryGeometry,
  BranchConnector,
  LayoutOptions,
  LineStyle,
  MindMapLayoutKind,
  MindMapLayoutResult,
  MindMapTree,
  Rect,
  TopicBox,
} from '../types.js';
import { connectorPath } from './connectors.js';
import { type Gaps, ShapeCache, layoutLogicLeft, layoutLogicRight, placeTree } from './logic.js';
import { layoutMap } from './map.js';
import { layoutOrgDown } from './org.js';
import { rangeGeometry } from './ranges.js';
import { relationshipGeometry } from './relationships.js';
import { layoutTree } from './tree.js';

export const DEFAULT_LAYOUT_OPTIONS = {
  hGap: 40,
  vGap: 12,
  levelGap: { MAP: 56, LOGIC_RIGHT: 56, LOGIC_LEFT: 56, ORG_DOWN: 48, TREE: 24 },
  lineStyle: 'CURVED',
} as const satisfies Required<LayoutOptions>;

type LayoutFn = (tree: MindMapTree, gaps: Gaps, cache: ShapeCache) => Map<string, TopicBox>;

/** One entry per layout. Every layout except `MAP` ignores the topics' `side` (and never changes it). */
const LAYOUTS: Record<
  MindMapLayoutKind,
  { readonly layout: LayoutFn; readonly stacking: 'hGap' | 'vGap' }
> = {
  MAP: { layout: layoutMap, stacking: 'vGap' },
  LOGIC_RIGHT: { layout: layoutLogicRight, stacking: 'vGap' },
  LOGIC_LEFT: { layout: layoutLogicLeft, stacking: 'vGap' },
  ORG_DOWN: { layout: layoutOrgDown, stacking: 'hGap' },
  TREE: { layout: layoutTree, stacking: 'vGap' },
};

/** Shared across calls: an edit re-lays out only the dirty path to the root. */
const sharedCache = new ShapeCache();

/**
 * Lays out the (visible) tree: topic boxes, branch connectors, boundaries, summary brackets and relationship curves.
 * Deterministic: the same input gives the same output, and a subtree's shape depends only on that subtree. The root's
 * centre is at (0, 0); floating subtrees are placed at their positions.
 */
export function layoutMindMap(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  options: LayoutOptions = {},
): MindMapLayoutResult {
  return layoutWithCache(tree, layout, options, sharedCache);
}

/** `layoutMindMap` with an explicit cache (internal; tests compare the shared cache with a cold one). */
export function layoutWithCache(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  options: LayoutOptions,
  cache: ShapeCache,
): MindMapLayoutResult {
  const boxes = LAYOUTS[layout].layout(tree, gapsOf(layout, options), cache);
  placeFloating(tree, layout, options, cache, boxes);
  cache.commit();
  const lineStyle = options.lineStyle ?? DEFAULT_LAYOUT_OPTIONS.lineStyle;
  const { boundaries, summaries } = rangeGeometry(tree, boxes, layout === 'MAP');
  const relationships = relationshipGeometry(tree, boxes);
  const curves = [
    ...summaries.map((summary) => summary.bracket),
    ...relationships.map((relationship) => relationship.points),
  ];
  return {
    boxes,
    connectors: connectorsOf(tree, boxes, lineStyle),
    boundaries,
    summaries,
    relationships,
    bounds: boundsOf(boxes, boundaries, curves),
  };
}

function gapsOf(layout: MindMapLayoutKind, options: LayoutOptions): Gaps {
  const { stacking } = LAYOUTS[layout];
  return {
    sibling: options[stacking] ?? DEFAULT_LAYOUT_OPTIONS[stacking],
    level: options.levelGap?.[layout] ?? DEFAULT_LAYOUT_OPTIONS.levelGap[layout],
  };
}

/**
 * Floating subtrees: a `LOGIC_RIGHT` tree (an `ORG_DOWN` one in `ORG_DOWN`) with the floating topic's centre at its
 * `floatingPosition`, relative to the root's centre (the origin). Overlap with the main tree is the user's choice.
 */
function placeFloating(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  options: LayoutOptions,
  cache: ShapeCache,
  boxes: Map<string, TopicBox>,
): void {
  if (tree.floating.length === 0) return;
  const kind = layout === 'ORG_DOWN' ? 'ORG_DOWN' : 'LOGIC_RIGHT';
  const gaps = gapsOf(kind, options);
  for (const id of tree.floating) {
    const centre = tree.nodes.get(id)!.floatingPosition ?? { x: 0, y: 0 };
    if (kind === 'ORG_DOWN') placeTree(tree, id, 'VERTICAL', 'DOWN', gaps, cache, centre, boxes);
    else placeTree(tree, id, 'HORIZONTAL', 'RIGHT', gaps, cache, centre, boxes);
  }
}

function connectorsOf(
  tree: MindMapTree,
  boxes: ReadonlyMap<string, TopicBox>,
  lineStyle: LineStyle,
): BranchConnector[] {
  const connectors: BranchConnector[] = [];
  for (const [id, box] of boxes) {
    const node = tree.nodes.get(id)!;
    // The roots (main and floating) have no parent; summary topics hang from a bracket instead.
    const parentId = node.parentId;
    if (id === tree.rootId || parentId === null || (node.summaryId ?? null) !== null) continue;
    connectors.push({
      from: parentId,
      to: id,
      points: connectorPath(boxes.get(parentId)!, box, box.side, lineStyle),
      lineStyle,
    });
  }
  return connectors;
}

/**
 * Union of everything drawn: boxes, boundaries, summary brackets and relationship curves (their end and control
 * points, which contain the Bézier curve).
 */
function boundsOf(
  boxes: ReadonlyMap<string, TopicBox>,
  boundaries: readonly BoundaryGeometry[],
  polylines: ReadonlyArray<readonly number[]>,
): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const addRect = (rect: Rect) => {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  };
  for (const box of boxes.values()) addRect(box);
  for (const boundary of boundaries) addRect(boundary.rect);
  for (const points of polylines) {
    for (let i = 0; i + 1 < points.length; i += 2) {
      addRect({ x: points[i]!, y: points[i + 1]!, width: 0, height: 0 });
    }
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
