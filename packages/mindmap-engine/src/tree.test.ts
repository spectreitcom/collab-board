import { describe, expect, it } from 'vitest';

import {
  branchIndexOf,
  buildTree,
  childrenOf,
  componentRootOf,
  depthOf,
  focusedTree,
  isAncestor,
  isFloatingRoot,
  isSummaryTopic,
  parentOf,
  rangesOf,
  summaryTopicsOf,
  visibleTree,
} from './tree.js';
import type { TopicNode } from './types.js';

const ZERO = { dx: 0, dy: 0 };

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

describe('focusedTree', () => {
  const focusNodes: TopicNode[] = [
    node('root', null, 'a0'),
    node('a', 'root', 'a0'),
    node('a1', 'a', 'a0'),
    node('a2', 'a', 'a1'),
    node('a1x', 'a1', 'a0'),
    { ...node('sum', 'a', 'a0'), summaryId: 's1' },
    node('b', 'root', 'a1'),
    { ...node('f', null, 'a0'), floatingPosition: { x: 500, y: 0 } },
    node('f1', 'f', 'a0'),
  ];
  const tree = buildTree(focusNodes, 'root', {
    ranges: [
      { id: 's1', kind: 'SUMMARY', parentTopicId: 'a', memberIds: ['a1', 'a2'], topicId: 'sum' },
      { id: 'bd', kind: 'BOUNDARY', parentTopicId: 'root', memberIds: ['a', 'b'] },
    ],
    relationships: [
      { id: 'inside', fromTopicId: 'a1', toTopicId: 'a2', controls: [ZERO, ZERO] },
      { id: 'out', fromTopicId: 'a1x', toTopicId: 'b', controls: [ZERO, ZERO] },
      { id: 'floating', fromTopicId: 'f1', toTopicId: 'a2', controls: [ZERO, ZERO] },
      { id: 'focusOut', fromTopicId: 'a', toTopicId: 'b', controls: [ZERO, ZERO] },
      { id: 'allOut', fromTopicId: 'b', toTopicId: 'f1', controls: [ZERO, ZERO] },
    ],
  });

  it('keeps only the focus topic and its subtree, with the focus topic as the root', () => {
    const focused = focusedTree(tree, 'a');
    expect(focused.rootId).toBe('a');
    expect([...focused.nodes.keys()].sort()).toEqual(['a', 'a1', 'a1x', 'a2', 'sum']);
    expect(childrenOf(focused, 'a')).toEqual(['a1', 'a2']);
    expect(parentOf(focused, 'a')).toBeNull();
    expect(focused.floating).toEqual([]);
    expect([...focused.ranges.keys()]).toEqual(['s1']);
    expect(rangesOf(focused, 'root')).toEqual([]);
  });

  it('draws relationships to topics outside the focus dashed to the focus topic', () => {
    const focused = focusedTree(tree, 'a');
    expect(focused.relationships).toEqual([
      { id: 'inside', from: 'a1', to: 'a2', controls: [ZERO, ZERO], dashed: false },
      { id: 'out', from: 'a1x', to: 'a', controls: [ZERO, ZERO], dashed: true },
      { id: 'floating', from: 'a', to: 'a2', controls: [ZERO, ZERO], dashed: true },
    ]);
  });

  it('focuses a floating subtree without the attached tree', () => {
    const focused = focusedTree(tree, 'f');
    expect([...focused.nodes.keys()].sort()).toEqual(['f', 'f1']);
    expect(focused.relationships.map((r) => [r.id, r.from, r.to, r.dashed])).toEqual([
      ['floating', 'f1', 'f', true],
      ['allOut', 'f', 'f1', true],
    ]);
  });

  it('returns the tree itself for the root or an id outside the tree', () => {
    expect(focusedTree(tree, 'root')).toBe(tree);
    expect(focusedTree(tree, 'nope')).toBe(tree);
  });

  it('applies folds after the focus (hidden ends move to the nearest visible topic)', () => {
    const visible = visibleTree(focusedTree(tree, 'a'), new Set(['a1']));
    expect([...visible.nodes.keys()].sort()).toEqual(['a', 'a1', 'a2', 'sum']);
    expect(visible.relationships.find((r) => r.id === 'out')).toMatchObject({
      from: 'a1',
      to: 'a',
      dashed: true,
    });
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

describe('buildTree with structure (summaries, floating topics, relationships)', () => {
  const structured: TopicNode[] = [
    node('root', null, 'a0'),
    node('a', 'root', 'a0'),
    node('b', 'root', 'a1'),
    node('c', 'root', 'a2'),
    node('b1', 'b', 'a0'),
    { ...node('sum', 'root', 'a0'), summaryId: 's1' },
    node('sumChild', 'sum', 'a0'),
    { ...node('stray', 'root', 'a0'), summaryId: 'unknown' },
    { ...node('f2', null, 'a1'), floatingPosition: { x: 0, y: 900 } },
    { ...node('f1', null, 'a0'), floatingPosition: { x: 900, y: 0 } },
    node('f1a', 'f1', 'a0'),
    node('noPosition', null, 'a0'),
  ];
  const tree = buildTree(structured, 'root', {
    ranges: [
      { id: 's1', kind: 'SUMMARY', parentTopicId: 'root', memberIds: ['a', 'b'], topicId: 'sum' },
      { id: 'bd', kind: 'BOUNDARY', parentTopicId: 'root', memberIds: ['b', 'c'] },
      { id: 'gone', kind: 'BOUNDARY', parentTopicId: 'missing', memberIds: ['x'] },
    ],
    relationships: [
      { id: 'r1', fromTopicId: 'b1', toTopicId: 'f1a', controls: [ZERO, ZERO] },
      { id: 'r2', fromTopicId: 'a', toTopicId: 'nope', controls: [ZERO, ZERO] },
    ],
  });

  it('keeps summary topics out of the ordinary children but in the tree', () => {
    expect(childrenOf(tree, 'root')).toEqual(['a', 'b', 'c']);
    expect(tree.nodes.has('sum')).toBe(true);
    expect(childrenOf(tree, 'sum')).toEqual(['sumChild']);
    expect(isSummaryTopic(tree, 'sum')).toBe(true);
    expect(isSummaryTopic(tree, 'a')).toBe(false);
    expect(summaryTopicsOf(tree, 'root')).toEqual(['sum']);
    expect(parentOf(tree, 'sum')).toBe('root');
  });

  it('leaves out a summary topic without its summary', () => {
    expect(tree.nodes.has('stray')).toBe(false);
  });

  it('keeps the ranges of parents in the tree, sorted by id per parent', () => {
    expect([...tree.ranges.keys()].sort()).toEqual(['bd', 's1']);
    expect(tree.ranges.get('s1')).toEqual({
      id: 's1',
      kind: 'SUMMARY',
      parentTopicId: 'root',
      memberIds: ['a', 'b'],
      topicId: 'sum',
    });
    expect(tree.ranges.get('bd')!.topicId).toBeNull();
    expect(rangesOf(tree, 'root')).toEqual(['bd', 's1']);
  });

  it('makes floating topics with a position extra roots of their own subtrees', () => {
    expect(tree.floating).toEqual(['f1', 'f2']);
    expect(childrenOf(tree, 'f1')).toEqual(['f1a']);
    expect(parentOf(tree, 'f1')).toBeNull();
    expect(isFloatingRoot(tree, 'f1')).toBe(true);
    expect(isFloatingRoot(tree, 'root')).toBe(false);
    expect(componentRootOf(tree, 'f1a')).toBe('f1');
    expect(componentRootOf(tree, 'b1')).toBe('root');
    expect(tree.nodes.has('noPosition')).toBe(false);
    expect(branchIndexOf(tree, 'f1a')).toBeNull();
  });

  it('keeps relationships whose endpoints are both in the tree', () => {
    expect(tree.relationships).toEqual([
      { id: 'r1', from: 'b1', to: 'f1a', controls: [ZERO, ZERO], dashed: false },
    ]);
  });

  it('gives a root summary topic no branch index', () => {
    expect(branchIndexOf(tree, 'sum')).toBeNull();
  });

  it('visibleTree hides the summary, its topic and ranges of a collapsed parent', () => {
    const visible = visibleTree(tree, new Set(['root']));
    expect([...visible.nodes.keys()].sort()).toEqual(['f1', 'f1a', 'f2', 'root']);
    expect(visible.ranges.size).toBe(0);
    expect(visible.floating).toEqual(['f1', 'f2']);
    // b1 is hidden: the relationship is drawn dashed from its nearest visible ancestor.
    expect(visible.relationships).toEqual([
      { id: 'r1', from: 'root', to: 'f1a', controls: [ZERO, ZERO], dashed: true },
    ]);
  });

  it('visibleTree keeps summaries of a parent whose member is collapsed', () => {
    const visible = visibleTree(tree, new Set(['b', 'sum']));
    expect(visible.ranges.size).toBe(2);
    expect(visible.nodes.has('sum')).toBe(true);
    expect(visible.nodes.has('sumChild')).toBe(false);
    expect(visible.relationships[0]).toMatchObject({ from: 'b', to: 'f1a', dashed: true });
  });

  it('drops a relationship from a topic to itself', () => {
    const local = buildTree(structured, 'root', {
      relationships: [{ id: 'r', fromTopicId: 'b', toTopicId: 'b', controls: [ZERO, ZERO] }],
    });
    expect(local.relationships).toEqual([]);
  });

  it('visibleTree drops a relationship whose ends fold into the same topic', () => {
    const local = buildTree(structured, 'root', {
      relationships: [{ id: 'r', fromTopicId: 'b1', toTopicId: 'b', controls: [ZERO, ZERO] }],
    });
    expect(visibleTree(local, new Set(['b'])).relationships).toEqual([]);
  });
});
