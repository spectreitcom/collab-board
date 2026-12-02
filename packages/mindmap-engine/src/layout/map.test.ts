import { describe, expect, it } from 'vitest';

import { buildTree } from '../tree.js';
import type { TopicNode, TopicSide } from '../types.js';
import { ShapeCache } from './logic.js';
import { layoutMap } from './map.js';

function node(
  id: string,
  parentId: string | null,
  orderKey: string,
  width: number,
  height: number,
  side: TopicSide | null = null,
): TopicNode {
  return { id, parentId, orderKey, side, width, height };
}

const gaps = { sibling: 12, level: 56 };

describe('layoutMap', () => {
  const tree = buildTree(
    [
      node('r', null, 'a0', 100, 40),
      node('R1', 'r', 'a0', 80, 20, 'RIGHT'),
      node('L1', 'r', 'a1', 80, 30, 'LEFT'),
      node('R2', 'r', 'a2', 80, 20, 'RIGHT'),
      node('N', 'r', 'a3', 80, 20), // no side: treated as RIGHT
      node('L1a', 'L1', 'a0', 60, 10),
    ],
    'r',
  );
  const boxes = layoutMap(tree, gaps, new ShapeCache());

  it('centres the root at the origin', () => {
    expect(boxes.get('r')).toEqual({ x: -50, y: -20, width: 100, height: 40, side: 'RIGHT' });
  });

  it('stacks right children in order, centred on the root', () => {
    // Span 20 + 12 + 20 + 12 + 20 = 84 → starts at -42.
    expect(boxes.get('R1')).toEqual({ x: 106, y: -42, width: 80, height: 20, side: 'RIGHT' });
    expect(boxes.get('R2')).toEqual({ x: 106, y: -10, width: 80, height: 20, side: 'RIGHT' });
    expect(boxes.get('N')).toEqual({ x: 106, y: 22, width: 80, height: 20, side: 'RIGHT' });
  });

  it('mirrors the left side on x', () => {
    expect(boxes.get('L1')).toEqual({ x: -186, y: -15, width: 80, height: 30, side: 'LEFT' });
    expect(boxes.get('L1a')).toEqual({
      x: -186 - 56 - 60,
      y: -5,
      width: 60,
      height: 10,
      side: 'LEFT',
    });
  });

  it('lays out a lone root', () => {
    const lone = layoutMap(
      buildTree([node('r', null, 'a0', 100, 40)], 'r'),
      gaps,
      new ShapeCache(),
    );
    expect([...lone.values()]).toEqual([{ x: -50, y: -20, width: 100, height: 40, side: 'RIGHT' }]);
  });
});
