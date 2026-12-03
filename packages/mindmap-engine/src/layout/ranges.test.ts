import { describe, expect, it } from 'vitest';

import { buildTree, visibleTree } from '../tree.js';
import type { TopicNode } from '../types.js';
import { layoutMindMap } from './index.js';

function node(id: string, parentId: string | null, width = 80, height = 20): TopicNode {
  return { id, parentId, orderKey: 'a0', side: null, width, height };
}

// r → a, b, c (in id order); summary s1 over b..c; boundary over a..b.
const nodes: TopicNode[] = [
  node('r', null, 100, 40),
  node('a', 'r'),
  node('b', 'r'),
  node('c', 'r'),
  { ...node('s', 'r', 60, 100), summaryId: 's1' },
];
const ranges = [
  { id: 's1', kind: 'SUMMARY' as const, parentTopicId: 'r', memberIds: ['b', 'c'], topicId: 's' },
  { id: 'bd', kind: 'BOUNDARY' as const, parentTopicId: 'r', memberIds: ['a', 'b'] },
];

describe('summaries', () => {
  const result = layoutMindMap(buildTree(nodes, 'r', { ranges }), 'LOGIC_RIGHT');

  it('grows the summarised span to the summary subtree and centres the members in it', () => {
    // a: band 0..20; the span b..c (52) grows to the summary's 100 and starts after a gap at 32.
    expect(result.boxes.get('a')).toMatchObject({ x: 106, y: -66 });
    expect(result.boxes.get('b')).toMatchObject({ x: 106, y: -10 });
    expect(result.boxes.get('c')).toMatchObject({ x: 106, y: 22 });
  });

  it('places the summary topic 24 past the widest member, centred on the span', () => {
    expect(result.boxes.get('s')).toEqual({
      x: 210,
      y: -34,
      width: 60,
      height: 100,
      side: 'RIGHT',
    });
  });

  it('draws the bracket between the members and the summary topic, pointing at it', () => {
    expect(result.summaries).toEqual([
      { id: 's1', bracket: [192, -10, 198, -10, 198, 16, 204, 16, 198, 16, 198, 42, 192, 42] },
    ]);
  });

  it('has no branch connector to the summary topic', () => {
    expect(result.connectors.map((c) => c.to).sort()).toEqual(['a', 'b', 'c']);
  });

  it('copes with members that are not contiguous (spans min..max) and ignores unknown ids', () => {
    const loose = layoutMindMap(
      buildTree(nodes, 'r', {
        ranges: [{ ...ranges[0]!, memberIds: ['c', 'nope', 'a'] }],
      }),
      'LOGIC_RIGHT',
    );
    const s = loose.boxes.get('s')!;
    const a = loose.boxes.get('a')!;
    const c = loose.boxes.get('c')!;
    expect(s.y + s.height / 2).toBeCloseTo((a.y + c.y + c.height) / 2);
  });

  it('skips a summary none of whose members are known', () => {
    const none = layoutMindMap(
      buildTree(nodes, 'r', { ranges: [{ ...ranges[0]!, memberIds: ['nope'] }] }),
      'LOGIC_RIGHT',
    );
    expect(none.boxes.has('s')).toBe(false);
    expect(none.summaries).toEqual([]);
  });
});

describe('boundaries', () => {
  it('wraps the member subtrees with a padding of 8, the title anchored at the top centre', () => {
    const result = layoutMindMap(buildTree(nodes, 'r', { ranges }), 'LOGIC_RIGHT');
    expect(result.boundaries).toEqual([
      {
        id: 'bd',
        rect: { x: 98, y: -74, width: 96, height: 92 },
        titleAnchor: { x: 146, y: -74 },
      },
    ]);
  });

  it('is left out while its parent is folded away', () => {
    const tree = buildTree(nodes, 'r', { ranges });
    const result = layoutMindMap(visibleTree(tree, new Set(['r'])), 'LOGIC_RIGHT');
    expect(result.boundaries).toEqual([]);
    expect(result.summaries).toEqual([]);
    expect([...result.boxes.keys()]).toEqual(['r']);
  });
});
