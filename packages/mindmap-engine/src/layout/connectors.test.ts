import { describe, expect, it } from 'vitest';

import { connectorPath } from './connectors.js';

const parent = { x: 0, y: 0, width: 100, height: 40 };

describe('connectorPath', () => {
  it('RIGHT: from the parent’s right edge to the child’s left edge, controls at the horizontal midpoint', () => {
    expect(connectorPath(parent, { x: 156, y: 0, width: 80, height: 20 }, 'RIGHT')).toEqual([
      100, 20, 128, 20, 128, 10, 156, 10,
    ]);
  });

  it('LEFT: from the parent’s left edge to the child’s right edge', () => {
    expect(connectorPath(parent, { x: -136, y: 30, width: 80, height: 20 }, 'LEFT')).toEqual([
      0, 20, -28, 20, -28, 40, -56, 40,
    ]);
  });

  it('DOWN: from the parent’s bottom centre to the child’s top centre, controls at the vertical midpoint', () => {
    expect(connectorPath(parent, { x: 0, y: 88, width: 80, height: 20 }, 'DOWN')).toEqual([
      50, 40, 50, 64, 40, 64, 40, 88,
    ]);
  });
});

describe('connectorPath line styles', () => {
  const right = { x: 156, y: 0, width: 80, height: 20 };
  const down = { x: 0, y: 88, width: 80, height: 20 };
  const indented = { x: 24, y: 52, width: 80, height: 20 };

  it('CURVED is the default Bézier', () => {
    expect(connectorPath(parent, right, 'RIGHT', 'CURVED')).toEqual(
      connectorPath(parent, right, 'RIGHT'),
    );
  });

  it('STRAIGHT: two points between the same anchors', () => {
    expect(connectorPath(parent, right, 'RIGHT', 'STRAIGHT')).toEqual([100, 20, 156, 10]);
    expect(connectorPath(parent, down, 'DOWN', 'STRAIGHT')).toEqual([50, 40, 40, 88]);
  });

  it('ELBOW: orthogonal through the middle of the gap', () => {
    expect(connectorPath(parent, right, 'RIGHT', 'ELBOW')).toEqual([
      100, 20, 128, 20, 128, 10, 156, 10,
    ]);
    expect(
      connectorPath(parent, { x: -136, y: 30, width: 80, height: 20 }, 'LEFT', 'ELBOW'),
    ).toEqual([0, 20, -28, 20, -28, 40, -56, 40]);
    expect(connectorPath(parent, down, 'DOWN', 'ELBOW')).toEqual([50, 40, 50, 64, 40, 64, 40, 88]);
  });

  it('INDENT: an elbow from the parent’s bottom-left (inside the indent) to the child’s left edge', () => {
    expect(connectorPath(parent, indented, 'INDENT', 'ELBOW')).toEqual([12, 40, 12, 62, 24, 62]);
    expect(connectorPath(parent, indented, 'INDENT', 'STRAIGHT')).toEqual([12, 40, 24, 62]);
    // Curved: the elbow with a rounded corner.
    expect(connectorPath(parent, indented, 'INDENT', 'CURVED')).toEqual([
      12, 40, 12, 62, 12, 62, 24, 62,
    ]);
  });
});
