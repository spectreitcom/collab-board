/** Geometry of the flowchart symbols shared by rendering and hit testing (local box coordinates). */

/** Horizontal offset of the parallelogram's slanted sides: 20% of the width, at most half the height. */
export function parallelogramSlant(width: number, height: number): number {
  return Math.min(width * 0.2, height / 2);
}

/** Horizontal depth of the preparation hexagon's pointed ends: 20% of the width, at most half the height. */
export function preparationDepth(width: number, height: number): number {
  return Math.min(width * 0.2, height / 2);
}

/** Distance of the subprocess's vertical bars from the side edges: 10% of the width, clamped to 8..24. */
export function subprocessInset(width: number): number {
  return Math.min(24, Math.max(8, width * 0.1));
}

/** Flat `[x0, y0, x1, y1, …]` outline in local coordinates, clockwise from the top-left. */
export function polygonPoints(
  shape: 'parallelogram' | 'preparation',
  width: number,
  height: number,
): number[] {
  if (shape === 'parallelogram') {
    const s = parallelogramSlant(width, height);
    return [s, 0, width, 0, width - s, height, 0, height];
  }
  const d = preparationDepth(width, height);
  return [d, 0, width - d, 0, width, height / 2, width - d, height, d, height, 0, height / 2];
}
