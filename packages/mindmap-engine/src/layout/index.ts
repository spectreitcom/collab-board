import type {
  BranchConnector,
  LayoutOptions,
  MindMapLayoutKind,
  MindMapLayoutResult,
  MindMapTree,
  Rect,
  TopicBox,
} from '../types.js';
import { connectorPath } from './connectors.js';
import { type Gaps, ShapeCache, layoutLogicRight } from './logic.js';
import { layoutMap } from './map.js';
import { layoutOrgDown } from './org.js';

export const DEFAULT_LAYOUT_OPTIONS = {
  hGap: 40,
  vGap: 12,
  levelGap: { MAP: 56, LOGIC_RIGHT: 56, ORG_DOWN: 48 },
} as const satisfies Required<LayoutOptions>;

type LayoutFn = (tree: MindMapTree, gaps: Gaps, cache: ShapeCache) => Map<string, TopicBox>;

/** One entry per layout; new layouts (MM2: `LOGIC_LEFT`, `TREE`) plug in here. */
const LAYOUTS: Record<
  MindMapLayoutKind,
  { readonly layout: LayoutFn; readonly stacking: 'hGap' | 'vGap' }
> = {
  MAP: { layout: layoutMap, stacking: 'vGap' },
  LOGIC_RIGHT: { layout: layoutLogicRight, stacking: 'vGap' },
  ORG_DOWN: { layout: layoutOrgDown, stacking: 'hGap' },
};

/** Shared across calls: an edit re-lays out only the dirty path to the root. */
const cache = new ShapeCache();

/**
 * Lays out the (visible) tree. Deterministic: the same input gives the same output, and a subtree's shape depends
 * only on that subtree. The root's centre is at (0, 0).
 */
export function layoutMindMap(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  options: LayoutOptions = {},
): MindMapLayoutResult {
  const { layout: run, stacking } = LAYOUTS[layout];
  const gaps: Gaps = {
    sibling: options[stacking] ?? DEFAULT_LAYOUT_OPTIONS[stacking],
    level: options.levelGap?.[layout] ?? DEFAULT_LAYOUT_OPTIONS.levelGap[layout],
  };
  const boxes = run(tree, gaps, cache);
  cache.commit();
  return { boxes, connectors: connectorsOf(tree, boxes), bounds: boundsOf(boxes) };
}

function connectorsOf(tree: MindMapTree, boxes: ReadonlyMap<string, TopicBox>): BranchConnector[] {
  const connectors: BranchConnector[] = [];
  for (const [id, box] of boxes) {
    if (id === tree.rootId) continue;
    const parentId = tree.nodes.get(id)!.parentId!;
    connectors.push({
      from: parentId,
      to: id,
      points: connectorPath(boxes.get(parentId)!, box, box.side),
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
