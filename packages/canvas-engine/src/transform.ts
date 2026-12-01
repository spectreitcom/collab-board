import { boxCenter, normalizeRotation, rotatePoint } from './geometry.js';
import type { Box, Point, Size } from './types.js';

/** Converts a transformer result (node scaled by `scaleX`/`scaleY`) into an unscaled box. Flips are ignored. */
export function applyScale(box: Box, scaleX: number, scaleY: number, minSize: Size): Box {
  return {
    ...box,
    width: Math.max(minSize.width, box.width * Math.abs(scaleX)),
    height: Math.max(minSize.height, box.height * Math.abs(scaleY)),
  };
}

/**
 * Bound-box guard for interactive resizing: returns `next` when it is finite and at least `minSize`, otherwise
 * `previous` (the resize stops instead of collapsing or flipping the element).
 */
export function constrainTransformBox<T extends Box>(previous: T, next: T, minSize: Size): T {
  const finite = [next.x, next.y, next.width, next.height, next.rotation].every(Number.isFinite);
  if (!finite || next.width < minSize.width || next.height < minSize.height) return previous;
  return next;
}

/** Changes one side and scales the other to keep the aspect ratio; grows both if needed to respect `minSize`. */
export function resizeKeepingRatio(
  size: Size,
  change: { width?: number; height?: number },
  minSize: Size = { width: 1, height: 1 },
): Size {
  const ratio = size.width / size.height;
  let width: number;
  let height: number;
  if (change.width !== undefined) {
    width = change.width;
    height = width / ratio;
  } else if (change.height !== undefined) {
    height = change.height;
    width = height * ratio;
  } else {
    return size;
  }
  const grow = Math.max(1, minSize.width / width, minSize.height / height);
  return { width: width * grow, height: height * grow };
}

/** Sets the rotation while keeping the box's visual centre in place (Konva rotates around the top-left corner). */
export function rotateAroundCenter(box: Box, rotation: number): Box {
  const centre = boxCenter(box);
  const next = normalizeRotation(rotation);
  const offset = rotatePoint({ x: box.width / 2, y: box.height / 2 }, { x: 0, y: 0 }, next);
  return { ...box, rotation: next, x: centre.x - offset.x, y: centre.y - offset.y };
}

/** Snaps an angle to the nearest multiple of `step` when within `tolerance` degrees. */
export function snapRotation(degrees: number, step: number, tolerance: number): number {
  const angle = normalizeRotation(degrees);
  const nearest = Math.round(angle / step) * step;
  return Math.abs(angle - nearest) <= tolerance ? normalizeRotation(nearest) : angle;
}

export function snapToGrid(value: number, gridSize: number): number {
  if (gridSize <= 0) return value;
  const snapped = Math.round(value / gridSize) * gridSize;
  return snapped === 0 ? 0 : snapped;
}

export function translateBox(box: Box, delta: Point): Box {
  return { ...box, x: box.x + delta.x, y: box.y + delta.y };
}
