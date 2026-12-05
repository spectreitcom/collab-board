/** Width of the header band on the left of a pool, where lane names are written. */
export const POOL_HEADER_WIDTH = 32;

export interface LaneBand {
  id: string;
  /** Local offset from the pool top. */
  top: number;
  height: number;
}

/**
 * Lanes stacked top to bottom: each gets the pool height in proportion to its `size`; the last band ends exactly at
 * the bottom (no rounding gap).
 */
export function laneBands(
  height: number,
  lanes: readonly { id: string; size: number }[],
): LaneBand[] {
  const total = lanes.reduce((sum, lane) => sum + lane.size, 0);
  if (total <= 0) return [];
  const bands: LaneBand[] = [];
  let top = 0;
  lanes.forEach((lane, index) => {
    const bottom = index === lanes.length - 1 ? height : top + (height * lane.size) / total;
    bands.push({ id: lane.id, top, height: bottom - top });
    top = bottom;
  });
  return bands;
}

/** The band containing local height `y` (bottom edge belongs to the band below; the last band includes the bottom). */
export function laneAt(bands: readonly LaneBand[], y: number): LaneBand | undefined {
  return bands.find(
    (band, index) =>
      y >= band.top &&
      (y < band.top + band.height || (index === bands.length - 1 && y <= band.top + band.height)),
  );
}
