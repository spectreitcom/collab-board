import { describe, expect, it } from 'vitest';

import { anchorPoint, connectorBounds, resolveConnector, type Box } from './index.js';

const left: Box = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
const right: Box = { x: 300, y: 0, width: 100, height: 50, rotation: 0 };
const below: Box = { x: 0, y: 300, width: 100, height: 50, rotation: 0 };

describe('anchorPoint', () => {
  it('returns side midpoints, honouring rotation', () => {
    expect(anchorPoint(left, 'right')).toEqual({ x: 100, y: 25 });
    expect(anchorPoint(left, 'top')).toEqual({ x: 50, y: 0 });
    const rotated = anchorPoint({ ...left, rotation: 90 }, 'right');
    expect(rotated.x).toBeCloseTo(-25);
    expect(rotated.y).toBeCloseTo(100);
  });
});

describe('resolveConnector', () => {
  it('picks the facing sides automatically', () => {
    expect(
      resolveConnector(
        { box: left, anchor: 'auto', point: { x: 0, y: 0 } },
        { box: right, anchor: 'auto', point: { x: 0, y: 0 } },
      ),
    ).toEqual({ start: { x: 100, y: 25 }, end: { x: 300, y: 25 } });
    expect(
      resolveConnector(
        { box: left, anchor: 'auto', point: { x: 0, y: 0 } },
        { box: below, anchor: 'auto', point: { x: 0, y: 0 } },
      ),
    ).toEqual({ start: { x: 50, y: 50 }, end: { x: 50, y: 300 } });
  });

  it('uses explicit anchors and free points', () => {
    expect(
      resolveConnector(
        { box: left, anchor: 'bottom', point: { x: 0, y: 0 } },
        { box: null, anchor: 'auto', point: { x: 500, y: 500 } },
      ),
    ).toEqual({ start: { x: 50, y: 50 }, end: { x: 500, y: 500 } });
  });
});

describe('connectorBounds', () => {
  it('spans both ends and is never thinner than one unit', () => {
    expect(connectorBounds({ x: 10, y: 5 }, { x: -10, y: 5 })).toEqual({
      x: -10,
      y: 5,
      width: 20,
      height: 1,
    });
  });
});
