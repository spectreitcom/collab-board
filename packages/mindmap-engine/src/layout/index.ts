import type {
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
import { type Gaps, ShapeCache, layoutLogicLeft, layoutLogicRight } from './logic.js';
import { layoutMap } from './map.js';
import { layoutOrgDown } from './org.js';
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
 * Lays out the (visible) tree. Deterministic: the same input gives the same output, and a subtree's shape depends
 * only on that subtree. The root's centre is at (0, 0).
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
  const { layout: run, stacking } = LAYOUTS[layout];
  const gaps: Gaps = {
    sibling: options[stacking] ?? DEFAULT_LAYOUT_OPTIONS[stacking],
    level: options.levelGap?.[layout] ?? DEFAULT_LAYOUT_OPTIONS.levelGap[layout],
  };
  const boxes = run(tree, gaps, cache);
  cache.commit();
  const lineStyle = options.lineStyle ?? DEFAULT_LAYOUT_OPTIONS.lineStyle;
  return { boxes, connectors: connectorsOf(tree, boxes, lineStyle), bounds: boundsOf(boxes) };
}

function connectorsOf(
  tree: MindMapTree,
  boxes: ReadonlyMap<string, TopicBox>,
  lineStyle: LineStyle,
): BranchConnector[] {
  const connectors: BranchConnector[] = [];
  for (const [id, box] of boxes) {
    if (id === tree.rootId) continue;
    const parentId = tree.nodes.get(id)!.parentId!;
    connectors.push({
      from: parentId,
      to: id,
      points: connectorPath(boxes.get(parentId)!, box, box.side, lineStyle),
      lineStyle,
    });
  }
  return connectors;
}

function boundsOf(boxes: ReadonlyMap<string, TopicBox>): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes.values()) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
