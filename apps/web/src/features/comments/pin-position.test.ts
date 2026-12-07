import { describe, expect, it } from 'vitest';

import { pinPosition } from './pin-position';

const base = { x: 10, y: 20, detachedX: null, detachedY: null };

describe('pinPosition', () => {
  it('offsets from a live element', () => {
    expect(pinPosition({ ...base, elementId: 'e' }, new Map([['e', { x: 100, y: 200 }]]))).toEqual({
      x: 110,
      y: 220,
      detached: false,
    });
  });
  it('uses the stored position of a deleted element', () => {
    expect(pinPosition({ ...base, elementId: 'e', detachedX: 5, detachedY: 6 }, new Map())).toEqual(
      { x: 5, y: 6, detached: true },
    );
  });
  it('falls back to thread coordinates when the element is gone without a stored position', () => {
    expect(pinPosition({ ...base, elementId: 'e' }, new Map())).toEqual({
      x: 10,
      y: 20,
      detached: true,
    });
  });
  it('free pins use thread coordinates', () => {
    expect(pinPosition({ ...base, elementId: null }, new Map())).toEqual({
      x: 10,
      y: 20,
      detached: false,
    });
  });
});
