import { describe, expect, it } from 'vitest';

import { buildTree } from '../tree.js';
import type { TopicNode } from '../types.js';
import { ShapeCache } from './logic.js';
import { layoutOrgDown } from './org.js';

function node(
  id: string,
  parentId: string | null,
  orderKey: string,
  width: number,
  height: number,
): TopicNode {
  return { id, parentId, orderKey, side: null, width, height };
}

describe('layoutOrgDown', () => {
  it('swaps the axes: children below the parent, siblings left to right, parent centred on them', () => {
    const tree = buildTree(
      [
        node('r', null, 'a0', 100, 40),
        node('a', 'r', 'a0', 80, 20),
        node('b', 'r', 'a1', 80, 30),
        node('b1', 'b', 'a0', 30, 10),
      ],
      'r',
    );
    const boxes = layoutOrgDown(tree, { sibling: 40, level: 48 }, new ShapeCache());
    expect(boxes.get('r')).toEqual({ x: -50, y: -20, width: 100, height: 40, side: 'DOWN' });
    // Children span 80 + 40 + 80 = 200, centred under the root: it starts at -100.
    expect(boxes.get('a')).toEqual({ x: -100, y: 68, width: 80, height: 20, side: 'DOWN' });
    expect(boxes.get('b')).toEqual({ x: 20, y: 68, width: 80, height: 30, side: 'DOWN' });
    // b1 is centred under b and placed below b's own height.
    expect(boxes.get('b1')).toEqual({
      x: 45,
      y: 68 + 30 + 48,
      width: 30,
      height: 10,
      side: 'DOWN',
    });
  });
});
