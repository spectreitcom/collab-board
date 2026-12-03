import type { Viewport } from '@board/canvas-engine';
import type { BackgroundPattern } from '@board/contracts';
import type { CSSProperties } from 'react';

/** World size of one dot / grid cell. */
export const PATTERN_CELL = 24;
/** The cell doubles while it would be smaller than this on screen (zoomed far out). */
const MIN_SCREEN_CELL = 12;

const px = (value: number): string => `${Math.round(value * 100) / 100}px`;

/**
 * CSS background of the map container for the map's `backgroundPattern` (spec "Map options"): dots or grid lines in
 * the theme's `patternColor`, sized and positioned with the viewport so the pattern pans and zooms with the map.
 */
export function backgroundPatternStyle(
  pattern: BackgroundPattern,
  color: string,
  viewport: Viewport,
): CSSProperties {
  if (pattern === 'NONE') return {};
  let cell = PATTERN_CELL * viewport.zoom;
  while (cell < MIN_SCREEN_CELL) cell *= 2;
  const size = px(cell);
  const backgroundImage =
    pattern === 'DOTS'
      ? `radial-gradient(circle at center, ${color} 1.5px, transparent 1.5px)`
      : `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`;
  // Dots sit in the middle of each cell; grid lines on the cell edges (world multiples of the cell).
  const offset = pattern === 'DOTS' ? -cell / 2 : 0;
  return {
    backgroundImage,
    backgroundSize: `${size} ${size}`,
    backgroundPosition: `${px(viewport.x + offset)} ${px(viewport.y + offset)}`,
  };
}
