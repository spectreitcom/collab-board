import { describe, expect, it } from 'vitest';

import {
  applyScale,
  boxCenter,
  constrainTransformBox,
  resizeKeepingRatio,
  rotateAroundCenter,
  snapRotation,
  snapToGrid,
  translateBox,
} from './index.js';

describe('applyScale', () => {
  it('folds a transformer scale into width and height', () => {
    expect(
      applyScale({ x: 1, y: 2, width: 100, height: 50, rotation: 30 }, 1.5, 2, {
        width: 1,
        height: 1,
      }),
    ).toEqual({ x: 1, y: 2, width: 150, height: 100, rotation: 30 });
  });

  it('never goes below the minimum size and ignores flips', () => {
    expect(
      applyScale({ x: 0, y: 0, width: 100, height: 50, rotation: 0 }, -0.01, 0.1, {
        width: 20,
        height: 10,
      }),
    ).toMatchObject({ width: 20, height: 10 });
  });
});

describe('constrainTransformBox', () => {
  const oldBox = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };

  it('accepts boxes that respect the minimum size', () => {
    const next = { x: 0, y: 0, width: 50, height: 60, rotation: 0 };
    expect(constrainTransformBox(oldBox, next, { width: 20, height: 20 })).toBe(next);
  });

  it('keeps the previous box when the new one is too small or flipped', () => {
    expect(constrainTransformBox(oldBox, { ...oldBox, width: 10 }, { width: 20, height: 20 })).toBe(
      oldBox,
    );
    expect(
      constrainTransformBox(oldBox, { ...oldBox, height: -40 }, { width: 20, height: 20 }),
    ).toBe(oldBox);
  });

  it('rejects non-finite values', () => {
    expect(
      constrainTransformBox(oldBox, { ...oldBox, x: Number.NaN }, { width: 1, height: 1 }),
    ).toBe(oldBox);
  });
});

describe('resizeKeepingRatio', () => {
  const size = { width: 200, height: 100 };

  it('scales the other side when one side changes', () => {
    expect(resizeKeepingRatio(size, { width: 100 })).toEqual({ width: 100, height: 50 });
    expect(resizeKeepingRatio(size, { height: 300 })).toEqual({ width: 600, height: 300 });
  });

  it('respects the minimum size while keeping the ratio', () => {
    expect(resizeKeepingRatio(size, { width: 10 }, { width: 20, height: 20 })).toEqual({
      width: 40,
      height: 20,
    });
  });
});

describe('rotateAroundCenter', () => {
  it('changes the rotation while keeping the visual centre fixed', () => {
    const box = { x: 10, y: 20, width: 100, height: 40, rotation: 0 };
    const rotated = rotateAroundCenter(box, 90);
    expect(rotated.rotation).toBe(90);
    expect(rotated.width).toBe(100);
    const before = boxCenter(box);
    const after = boxCenter(rotated);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('normalizes the angle', () => {
    expect(rotateAroundCenter({ x: 0, y: 0, width: 1, height: 1, rotation: 0 }, -30).rotation).toBe(
      330,
    );
  });
});

describe('snapRotation', () => {
  it('snaps to the nearest step within the tolerance', () => {
    expect(snapRotation(44, 45, 5)).toBe(45);
    expect(snapRotation(358, 45, 5)).toBe(0);
    expect(snapRotation(30, 45, 5)).toBe(30);
  });
});

describe('snapToGrid / translateBox', () => {
  it('rounds to the grid', () => {
    expect(snapToGrid(13, 10)).toBe(10);
    expect(snapToGrid(-16, 10)).toBe(-20);
    expect(snapToGrid(7, 0)).toBe(7);
  });

  it('moves a box by a delta', () => {
    expect(
      translateBox({ x: 1, y: 1, width: 5, height: 5, rotation: 10 }, { x: -2, y: 3 }),
    ).toEqual({
      x: -1,
      y: 4,
      width: 5,
      height: 5,
      rotation: 10,
    });
  });
});
