import { describe, expect, it } from 'vitest';

import {
  controlsWithHandle,
  defaultControls,
  handlePoints,
  withHandleAt,
} from './relationship-controls';

// Start (0, 0), controls (10, -20) and (90, -20), end (100, 0).
const CURVE = [0, 0, 10, -20, 90, -20, 100, 0];

describe('relationship controls', () => {
  it('bows a new relationship to one side, symmetric between the two topics', () => {
    const [first, second] = defaultControls(
      { x: 0, y: 0, width: 100, height: 40 },
      { x: 300, y: 0, width: 100, height: 40 },
    );
    expect(first.dx).toBeGreaterThan(0);
    expect(second.dx).toBeLessThan(0);
    expect(first.dx).toBeCloseTo(-second.dx);
    expect(first.dy).toBeLessThan(0);
    expect(first.dy).toBeCloseTo(second.dy);
  });

  it('gives the two handle positions of a curve', () => {
    expect(handlePoints(CURVE)).toEqual([
      { x: 10, y: -20 },
      { x: 90, y: -20 },
    ]);
  });

  it('turns a dragged handle into an offset from its own end, keeping the other control', () => {
    const controls = [
      { dx: 10, dy: -20 },
      { dx: -10, dy: -20 },
    ] as const;
    expect(controlsWithHandle(CURVE, controls, 0, { x: 30, y: 40 })).toEqual([
      { dx: 30, dy: 40 },
      { dx: -10, dy: -20 },
    ]);
    expect(controlsWithHandle(CURVE, controls, 1, { x: 80, y: 10 })).toEqual([
      { dx: 10, dy: -20 },
      { dx: -20, dy: 10 },
    ]);
  });

  it('moves the preview curve control and its label point with the handle', () => {
    const moved = withHandleAt({ points: CURVE, labelAt: { x: 50, y: -15 } }, 1, { x: 90, y: 20 });
    expect(moved.points).toEqual([0, 0, 10, -20, 90, 20, 100, 0]);
    expect(moved.labelAt).toEqual({ x: 50, y: 0 });
  });
});
