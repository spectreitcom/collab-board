import type { FrameElement } from '@board/contracts';
import { laneAt, laneBands, POOL_HEADER_WIDTH, type Point, type Rect } from '@board/canvas-engine';

/** Whether the frame is a BPMN pool (it has lanes). */
export function isPool(element: FrameElement): boolean {
  return element.properties.lanes !== undefined;
}

export function bandsOf(element: FrameElement) {
  return laneBands(element.height, element.properties.lanes ?? []);
}

/** Id of the lane whose header band is under `point`, or null (not a pool, or outside the header band). */
export function laneHeaderAt(element: FrameElement, point: Point): string | null {
  if (!isPool(element)) return null;
  const x = point.x - element.x;
  if (x < 0 || x > Math.min(POOL_HEADER_WIDTH, element.width)) return null;
  return laneAt(bandsOf(element), point.y - element.y)?.id ?? null;
}

/** World rectangle where a lane name is edited: across the header band, centred on the lane (at least 160 wide). */
export function laneNameRect(element: FrameElement, laneId: string): Rect | null {
  const band = bandsOf(element).find((b) => b.id === laneId);
  if (!band) return null;
  const height = 28;
  return {
    x: element.x,
    y: element.y + band.top + band.height / 2 - height / 2,
    width: Math.max(160, Math.min(POOL_HEADER_WIDTH, element.width)),
    height,
  };
}
