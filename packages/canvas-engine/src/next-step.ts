import type { AnchorSide } from './connector.js';
import type { Rect } from './types.js';

export const NEXT_STEP_GAP = 80;
export const NEXT_STEP_MAX_TRIES = 20;

const OPPOSITE: Record<AnchorSide, AnchorSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

export function oppositeSide(side: AnchorSide): AnchorSide {
  return OPPOSITE[side];
}

// Strict overlap: rects that merely touch along an edge do not collide.
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Rect for a new element next to `source` on `side`: same size, centred on the source's axis,
 * `NEXT_STEP_GAP` away. While it collides with an obstacle it moves further by gap + size,
 * at most `NEXT_STEP_MAX_TRIES` candidates; the last candidate is returned if none is free.
 */
export function nextStepRect(source: Rect, side: AnchorSide, obstacles: readonly Rect[]): Rect {
  const horizontal = side === 'left' || side === 'right';
  const sign = side === 'right' || side === 'bottom' ? 1 : -1;
  const step = NEXT_STEP_GAP + (horizontal ? source.width : source.height);
  let candidate: Rect = {
    x: horizontal ? source.x + sign * step : source.x,
    y: horizontal ? source.y : source.y + sign * step,
    width: source.width,
    height: source.height,
  };
  for (let tries = 1; tries < NEXT_STEP_MAX_TRIES; tries += 1) {
    if (!obstacles.some((obstacle) => overlaps(candidate, obstacle))) break;
    candidate = horizontal
      ? { ...candidate, x: candidate.x + sign * step }
      : { ...candidate, y: candidate.y + sign * step };
  }
  return candidate;
}
