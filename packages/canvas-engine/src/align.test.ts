import { describe, expect, it } from 'vitest';

import { alignRects, distributeRects } from './index.js';

const items = [
  { id: 'a', rect: { x: 0, y: 0, width: 100, height: 50 } },
  { id: 'b', rect: { x: 200, y: 100, width: 50, height: 50 } },
  { id: 'c', rect: { x: 500, y: 20, width: 100, height: 100 } },
];

describe('alignRects', () => {
  it('aligns edges and centres to the selection bounds', () => {
    expect(alignRects(items, 'left')).toEqual(
      new Map([
        ['b', { x: -200, y: 0 }],
        ['c', { x: -500, y: 0 }],
      ]),
    );
    expect(alignRects(items, 'right').get('a')).toEqual({ x: 500, y: 0 });
    expect(alignRects(items, 'center').get('b')).toEqual({ x: 75, y: 0 });
    expect(alignRects(items, 'bottom').get('a')).toEqual({ x: 0, y: 100 });
    expect(alignRects(items, 'middle').get('c')).toEqual({ x: 0, y: 5 });
    expect(alignRects(items, 'top').has('a')).toBe(false);
  });

  it('needs two items', () => {
    expect(alignRects(items.slice(0, 1), 'left').size).toBe(0);
  });
});

describe('distributeRects', () => {
  it('makes the gaps equal, keeping the outer items in place', () => {
    const moves = distributeRects(items, 'horizontal');
    // Span 0–600, sizes 250 → gaps of 175: b starts at 275.
    expect(moves).toEqual(new Map([['b', { x: 75, y: 0 }]]));
    const vertical = distributeRects(items, 'vertical');
    expect(vertical.has('a')).toBe(false);
    expect(vertical.has('b')).toBe(false); // the bottom-most item stays
  });

  it('needs three items', () => {
    expect(distributeRects(items.slice(0, 2), 'horizontal').size).toBe(0);
  });
});
