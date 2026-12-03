import type { Rect } from '@board/canvas-engine';
import { type BranchConnector, taperedOutline } from '@board/mindmap-engine';

import type { MapLayout } from './use-layout';

/** Bounding box of `[x, y, …]` points. */
export function pointsBounds(points: readonly number[]): Rect {
  const xs = points.filter((_, i) => i % 2 === 0);
  const ys = points.filter((_, i) => i % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Width of the branch line into the connector's child (its resolved style). */
export const lineWidthOf = (map: MapLayout, connector: BranchConnector): number =>
  map.styles.get(connector.to)?.lineWidth ?? 1.5;

/** The filled outline of a tapered root → main line (3× to 1× the line width); `null` when the line is stroked. */
export function taperedPoints(map: MapLayout, connector: BranchConnector): number[] | null {
  if (!map.appearance.taperedBranches || connector.from !== map.visible.rootId) return null;
  const width = lineWidthOf(map, connector);
  return taperedOutline(connector, 3 * width, width);
}

/** World bounds a branch line is culled by: its points, or the tapered outline that reaches beyond them. */
export function branchLineBounds(map: MapLayout, connector: BranchConnector): Rect {
  const outline = taperedPoints(map, connector);
  return pointsBounds(outline && outline.length > 0 ? outline : connector.points);
}
