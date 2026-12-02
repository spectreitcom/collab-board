import { describe, expect, it } from 'vitest';

import { clampImageWidth } from './topic-image';

describe('clampImageWidth', () => {
  it('rounds and keeps widths within 16–800 px', () => {
    expect(clampImageWidth(240.4)).toBe(240);
    expect(clampImageWidth(3)).toBe(16);
    expect(clampImageWidth(16)).toBe(16);
    expect(clampImageWidth(800)).toBe(800);
    expect(clampImageWidth(5000)).toBe(800);
  });
});
