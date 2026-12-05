import { describe, expect, it } from 'vitest';

import { umlClassHeight, umlClassHitAt, umlClassLayout, umlClassRowRect } from './index.js';

const shape = { fontSize: 10, stereotype: false, attributes: 2, methods: 1 };
const box = { x: 100, y: 50, width: 200, height: umlClassHeight(shape) };

describe('umlClassLayout', () => {
  it('stacks the header and both compartments', () => {
    const layout = umlClassLayout(shape);
    expect(layout.headerHeight).toBeCloseTo(22);
    expect(layout.sections.attributes.top).toBeCloseTo(22);
    // 2 rows × 16 + 2 × 3 padding
    expect(layout.sections.attributes.height).toBeCloseTo(38);
    expect(layout.sections.methods.top).toBeCloseTo(60);
    expect(layout.sections.methods.height).toBeCloseTo(22);
    expect(layout.height).toBeCloseTo(82);
  });

  it('adds a stereotype line and keeps empty compartments as short strips', () => {
    const layout = umlClassLayout({ fontSize: 10, stereotype: true, attributes: 0, methods: 0 });
    expect(layout.stereotypeHeight).toBeCloseTo(12);
    expect(layout.headerHeight).toBeCloseTo(34);
    expect(layout.sections.attributes.height).toBeCloseTo(8);
    expect(layout.sections.methods.height).toBeCloseTo(8);
    expect(layout.height).toBeCloseTo(50);
  });
});

describe('umlClassHitAt', () => {
  it('finds the header, member rows and compartments outside rows', () => {
    expect(umlClassHitAt(box, shape, { x: 150, y: 60 })).toBe('header');
    // attributes: rows start at 22 + 3 = 25 → row 0 in [25, 41), row 1 in [41, 57)
    expect(umlClassHitAt(box, shape, { x: 150, y: 50 + 30 })).toEqual({
      section: 'attributes',
      index: 0,
    });
    expect(umlClassHitAt(box, shape, { x: 150, y: 50 + 45 })).toEqual({
      section: 'attributes',
      index: 1,
    });
    // bottom padding of attributes
    expect(umlClassHitAt(box, shape, { x: 150, y: 50 + 58 })).toEqual({
      section: 'attributes',
      index: -1,
    });
    expect(umlClassHitAt(box, shape, { x: 150, y: 50 + 70 })).toEqual({
      section: 'methods',
      index: 0,
    });
  });

  it('reports an empty compartment with index -1 and null outside', () => {
    const empty = { fontSize: 10, stereotype: false, attributes: 0, methods: 0 };
    expect(umlClassHitAt(box, empty, { x: 150, y: 50 + 25 })).toEqual({
      section: 'attributes',
      index: -1,
    });
    expect(umlClassHitAt(box, empty, { x: 150, y: 50 + 35 })).toEqual({
      section: 'methods',
      index: -1,
    });
    expect(umlClassHitAt(box, shape, { x: 99, y: 60 })).toBeNull();
    expect(umlClassHitAt(box, shape, { x: 150, y: 49 })).toBeNull();
    expect(umlClassHitAt(box, shape, { x: 150, y: 50 + 83 })).toBeNull();
  });
});

describe('umlClassRowRect', () => {
  it('returns the world rectangle of a member row', () => {
    expect(umlClassRowRect(box, shape, 'attributes', 1)).toEqual({
      x: 100,
      y: expect.closeTo(91) as number,
      width: 200,
      height: expect.closeTo(16) as number,
    });
    expect(umlClassRowRect(box, shape, 'methods', 0).y).toBeCloseTo(50 + 63);
  });
});
