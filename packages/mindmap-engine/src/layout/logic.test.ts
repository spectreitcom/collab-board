import { describe, expect, it } from 'vitest';

import { buildTree } from '../tree.js';
import type { TopicNode } from '../types.js';
import { ShapeCache, layoutLogicRight, shapeSubtree } from './logic.js';

function node(
  id: string,
  parentId: string | null,
  orderKey: string,
  width: number,
  height: number,
): TopicNode {
  return { id, parentId, orderKey, side: null, width, height };
}

const gaps = { sibling: 12, level: 56 };

describe('layoutLogicRight', () => {
  it('centres the root at the origin and on its children, children to the right in order', () => {
    const tree = buildTree(
      [node('r', null, 'a0', 100, 40), node('a', 'r', 'a0', 80, 20), node('b', 'r', 'a1', 80, 30)],
      'r',
    );
    const boxes = layoutLogicRight(tree, gaps, new ShapeCache());
    expect(boxes.get('r')).toEqual({ x: -50, y: -20, width: 100, height: 40, side: 'RIGHT' });
    // Children span 20 + 12 + 30 = 62; the root is centred on it, so the span starts at -31.
    expect(boxes.get('a')).toEqual({ x: 106, y: -31, width: 80, height: 20, side: 'RIGHT' });
    expect(boxes.get('b')).toEqual({ x: 106, y: 1, width: 80, height: 30, side: 'RIGHT' });
  });

  it('centres children on a parent taller than their span', () => {
    const tree = buildTree(
      [node('r', null, 'a0', 100, 200), node('a', 'r', 'a0', 80, 20), node('b', 'r', 'a1', 80, 20)],
      'r',
    );
    const boxes = layoutLogicRight(tree, gaps, new ShapeCache());
    expect(boxes.get('a')).toMatchObject({ y: -26 });
    expect(boxes.get('b')).toMatchObject({ y: 6 });
  });

  it('places grandchildren after their own parent, which depends on that parent’s width', () => {
    const tree = buildTree(
      [
        node('r', null, 'a0', 100, 40),
        node('a', 'r', 'a0', 200, 20),
        node('a1', 'a', 'a0', 50, 20),
      ],
      'r',
    );
    const boxes = layoutLogicRight(tree, gaps, new ShapeCache());
    expect(boxes.get('a')).toMatchObject({ x: 106, y: -10 });
    expect(boxes.get('a1')).toMatchObject({ x: 106 + 200 + 56, y: -10 });
  });
});

describe('shapeSubtree memoisation', () => {
  const g = (sibling: number) => ({ sibling, level: 56 });
  const nodes = [
    node('r', null, 'a0', 100, 40),
    node('a', 'r', 'a0', 80, 20),
    node('a1', 'a', 'a0', 80, 20),
    node('b', 'r', 'a1', 80, 20),
    node('b1', 'b', 'a0', 80, 20),
  ];

  it('reuses unchanged subtrees and recomputes the dirty path only', () => {
    const cache = new ShapeCache();
    const before = shapeSubtree(buildTree(nodes, 'r'), 'r', 'HORIZONTAL', g(12), cache);
    cache.commit();
    const after = shapeSubtree(
      buildTree([...nodes, node('a2', 'a', 'a1', 80, 20)], 'r'),
      'r',
      'HORIZONTAL',
      g(12),
      cache,
    );
    cache.commit();

    expect(after).not.toBe(before);
    expect(after.children[0]).not.toBe(before.children[0]); // a: dirty
    expect(after.children[0]!.children[0]).toBe(before.children[0]!.children[0]); // a1: unchanged
    expect(after.children[1]).toBe(before.children[1]); // b: unchanged
  });

  it('recomputes a subtree when a size changes', () => {
    const cache = new ShapeCache();
    const before = shapeSubtree(buildTree(nodes, 'r'), 'r', 'HORIZONTAL', g(12), cache);
    cache.commit();
    const resized = nodes.map((n) => (n.id === 'b1' ? { ...n, height: 99 } : n));
    const after = shapeSubtree(buildTree(resized, 'r'), 'r', 'HORIZONTAL', g(12), cache);
    expect(after.children[1]).not.toBe(before.children[1]);
    expect(after.children[0]).toBe(before.children[0]);
  });

  it('keeps separate shapes per axis and gap', () => {
    const cache = new ShapeCache();
    const tree = buildTree(nodes, 'r');
    const horizontal = shapeSubtree(tree, 'r', 'HORIZONTAL', g(12), cache);
    expect(shapeSubtree(tree, 'r', 'VERTICAL', g(12), cache)).not.toBe(horizontal);
    expect(shapeSubtree(tree, 'r', 'HORIZONTAL', g(20), cache)).not.toBe(horizontal);
    expect(shapeSubtree(tree, 'r', 'HORIZONTAL', { sibling: 12, level: 99 }, cache)).not.toBe(
      horizontal,
    );
    expect(shapeSubtree(tree, 'r', 'HORIZONTAL', g(12), cache)).toBe(horizontal);
  });

  it('handles a 10 000-deep chain without recursion', () => {
    const chain: TopicNode[] = [node('n0', null, 'a0', 10, 10)];
    for (let i = 1; i < 10_000; i++) chain.push(node(`n${i}`, `n${i - 1}`, 'a0', 10, 10));
    const boxes = layoutLogicRight(buildTree(chain, 'n0'), gaps, new ShapeCache());
    expect(boxes.get('n9999')).toMatchObject({ x: -5 + 9_999 * 66, y: -5 });
  });
});
