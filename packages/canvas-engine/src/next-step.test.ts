import { describe, expect, it } from 'vitest';
import type { Rect } from './types.js';
import { nextStepRect, oppositeSide } from './next-step.js';

const SOURCE: Rect = { x: 0, y: 0, width: 160, height: 120 };

describe('nextStepRect', () => {
  it('places the rect a gap away on each side', () => {
    expect(nextStepRect(SOURCE, 'right', [])).toEqual({ x: 240, y: 0, width: 160, height: 120 });
    expect(nextStepRect(SOURCE, 'bottom', [])).toEqual({ x: 0, y: 200, width: 160, height: 120 });
    expect(nextStepRect(SOURCE, 'left', [])).toEqual({ x: -240, y: 0, width: 160, height: 120 });
    expect(nextStepRect(SOURCE, 'top', [])).toEqual({ x: 0, y: -200, width: 160, height: 120 });
  });

  it('skips past an obstacle', () => {
    const obstacle: Rect = { x: 250, y: 10, width: 50, height: 50 };
    expect(nextStepRect(SOURCE, 'right', [obstacle])).toEqual({
      x: 480,
      y: 0,
      width: 160,
      height: 120,
    });
  });

  it('does not treat touching edges as overlap', () => {
    const touching: Rect = { x: 400, y: 0, width: 50, height: 120 };
    expect(nextStepRect(SOURCE, 'right', [touching]).x).toBe(240);
  });

  it('gives up after the maximum number of tries and returns the last candidate', () => {
    const obstacles: Rect[] = Array.from({ length: 40 }, (_, i) => ({
      x: 240 + i * 240,
      y: 0,
      width: 160,
      height: 120,
    }));
    expect(nextStepRect(SOURCE, 'right', obstacles).x).toBe(240 + 19 * 240);
  });
});

describe('oppositeSide', () => {
  it('returns the opposite side', () => {
    expect(oppositeSide('top')).toBe('bottom');
    expect(oppositeSide('bottom')).toBe('top');
    expect(oppositeSide('left')).toBe('right');
    expect(oppositeSide('right')).toBe('left');
  });
});
