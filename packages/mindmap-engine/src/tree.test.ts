import { describe, expect, it } from 'vitest';

import {
  branchIndexOf,
  buildTree,
  childrenOf,
  depthOf,
  isAncestor,
  parentOf,
  visibleTree,
} from './tree.js';
import type { TopicNode } from './types.js';

function node(id: string, parentId: string | null, orderKey: string): TopicNode {
  return { id, parentId, orderKey, side: null, width: 100, height: 40 };
}

const nodes: TopicNode[] = [
  node('root', null, 'a0'),
  node('b', 'root', 'a1'),
  node('a', 'root', 'a1'),
  node('c', 'root', 'a0'),
  node('a1', 'a', 'a0'),
  node('a1x', 'a1', 'a0'),
  node('orphan', 'missing', 'a0'),
  node('floating', null, 'a0'),
];

describe('buildTree', () => {
  const tree = buildTree(nodes, 'root');

  it('sorts children by order key, breaking ties by id', () => {
    expect(childrenOf(tree, 'root')).toEqual(['c', 'a', 'b']);
  });

  it('contains only the root and its descendants', () => {
    expect([...tree.nodes.keys()].sort()).toEqual(['a', 'a1', 'a1x', 'b', 'c', 'root']);
    expect(childrenOf(tree, 'orphan')).toEqual([]);
  });

  it('does not depend on input order', () => {
    expect(buildTree([...nodes].reverse(), 'root')).toEqual(tree);
  });

  it('throws when the root is missing', () => {
    expect(() => buildTree(nodes, 'nope')).toThrow();
  });

  it('answers parent, depth and ancestry questions', () => {
    expect(parentOf(tree, 'a1x')).toBe('a1');
    expect(parentOf(tree, 'root')).toBeNull();
    expect(parentOf(tree, 'orphan')).toBeNull();
    expect(depthOf(tree, 'root')).toBe(0);
    expect(depthOf(tree, 'a1x')).toBe(3);
    expect(isAncestor(tree, 'a', 'a1x')).toBe(true);
    expect(isAncestor(tree, 'root', 'b')).toBe(true);
    expect(isAncestor(tree, 'a1x', 'a')).toBe(false);
    expect(isAncestor(tree, 'a', 'a')).toBe(false);
    expect(isAncestor(tree, 'b', 'a1')).toBe(false);
  });
});

describe('visibleTree', () => {
  const tree = buildTree(nodes, 'root');

  it('hides the descendants of collapsed topics but keeps the topic itself', () => {
    const visible = visibleTree(tree, new Set(['a']));
    expect([...visible.nodes.keys()].sort()).toEqual(['a', 'b', 'c', 'root']);
    expect(childrenOf(visible, 'a')).toEqual([]);
    expect(childrenOf(visible, 'root')).toEqual(['c', 'a', 'b']);
  });

  it('returns the same tree when nothing is collapsed', () => {
    expect(visibleTree(tree, new Set())).toBe(tree);
  });

  it('ignores collapsed ids that are not in the tree', () => {
    expect(visibleTree(tree, new Set(['nope'])).nodes.size).toBe(tree.nodes.size);
  });
});

describe('branchIndexOf', () => {
  const tree = buildTree(nodes, 'root');

  it('gives every topic of a branch the index of its root child', () => {
    // Root children in order: c, a, b.
    expect(branchIndexOf(tree, 'c')).toBe(0);
    for (const id of ['a', 'a1', 'a1x']) expect(branchIndexOf(tree, id)).toBe(1);
    expect(branchIndexOf(tree, 'b')).toBe(2);
  });

  it('is null for the root and topics outside the tree', () => {
    expect(branchIndexOf(tree, 'root')).toBeNull();
    expect(branchIndexOf(tree, 'floating')).toBeNull();
    expect(branchIndexOf(tree, 'orphan')).toBeNull();
  });
});
