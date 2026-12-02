import { describe, expect, it } from 'vitest';

import { snapRectToGrid, snapToElements } from './index.js';

const other = { x: 100, y: 100, width: 100, height: 100 };

describe('snapToElements', () => {
  it('snaps edges and centres within the threshold and returns guides', () => {
    const result = snapToElements({ x: 203, y: 147, width: 50, height: 50 }, [other], 5);
    // Left edge 203 → right edge 200; centre y 172 is not near 100/150/200, but top 147 → 150.
    expect(result.dx).toBe(-3);
    expect(result.dy).toBe(3);
    expect(result.guides).toEqual(
      expect.arrayContaining([
        { orientation: 'vertical', position: 200, from: 100, to: 200 },
        { orientation: 'horizontal', position: 150, from: 100, to: 250 },
      ]),
    );
  });

  it('does nothing outside the threshold', () => {
    expect(snapToElements({ x: 300, y: 300, width: 10, height: 10 }, [other], 5)).toEqual({
      dx: 0,
      dy: 0,
      guides: [],
    });
    expect(snapToElements(other, [], 5).guides).toEqual([]);
  });
});

describe('snapRectToGrid', () => {
  it('snaps the top-left corner to the grid', () => {
    expect(snapRectToGrid({ x: 23, y: -18, width: 5, height: 5 }, 20)).toEqual({
      dx: -3,
      dy: -2,
      guides: [],
    });
  });
});
