import { describe, expect, it } from 'vitest';

import { compareTopicOrder, keyBetween, keysBetween } from './ordering.js';

describe('ordering', () => {
  it('keyBetween(null, null) sorts before a key appended after it', () => {
    const first = keyBetween(null, null);
    const second = keyBetween(first, null);
    expect(first < second).toBe(true);
  });

  it('keyBetween places a key strictly between its neighbours', () => {
    const a = keyBetween(null, null);
    const c = keyBetween(a, null);
    const b = keyBetween(a, c);
    expect(a < b && b < c).toBe(true);
  });

  it('keysBetween returns n distinct ascending keys inside the range', () => {
    const a = keyBetween(null, null);
    const b = keyBetween(a, null);
    const keys = keysBetween(a, b, 3);
    const all = [a, ...keys, b];
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
    expect(all).toEqual([...all].sort());
  });

  it('compares by order key by code unit, then by id', () => {
    expect(
      compareTopicOrder({ id: 'b', orderKey: 'a0' }, { id: 'a', orderKey: 'a1' }),
    ).toBeLessThan(0);
    expect(
      compareTopicOrder({ id: 'b', orderKey: 'a0' }, { id: 'a', orderKey: 'a0' }),
    ).toBeGreaterThan(0);
    expect(compareTopicOrder({ id: 'x', orderKey: 'Z' }, { id: 'x', orderKey: 'a' })).toBeLessThan(
      0,
    );
  });
});
