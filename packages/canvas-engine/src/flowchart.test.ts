import { describe, expect, it } from 'vitest';

import { parallelogramSlant, polygonPoints, preparationDepth, subprocessInset } from './index.js';

describe('flowchart geometry', () => {
  it('computes the parallelogram slant, capped at half the height', () => {
    expect(parallelogramSlant(160, 120)).toBe(32);
    expect(parallelogramSlant(400, 60)).toBe(30);
  });

  it('computes the preparation depth, capped at half the height', () => {
    expect(preparationDepth(160, 120)).toBe(32);
    expect(preparationDepth(400, 60)).toBe(30);
  });

  it('computes the subprocess inset clamped to 8..24', () => {
    expect(subprocessInset(160)).toBe(16);
    expect(subprocessInset(40)).toBe(8);
    expect(subprocessInset(1000)).toBe(24);
  });

  it('builds polygon points clockwise from the top-left', () => {
    expect(polygonPoints('parallelogram', 160, 120)).toEqual([32, 0, 160, 0, 128, 120, 0, 120]);
    expect(polygonPoints('preparation', 160, 120)).toEqual([
      32, 0, 128, 0, 160, 60, 128, 120, 32, 120, 0, 60,
    ]);
  });
});
