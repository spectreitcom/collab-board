import { describe, expect, it } from 'vitest';

import { buildTree, visibleTree } from '../tree.js';
import type { Rect, TopicNode } from '../types.js';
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

describe('nested boundaries', () => {
  // r → a(a1, a2), b. Boundaries: a1..a2 (under a), a alone and a..b (under r).
  const tree = buildTree(
    [node('r', null, 100, 40), node('a', 'r'), node('b', 'r'), node('a1', 'a'), node('a2', 'a')],
    'r',
    {
      ranges: [
        { id: 'outer', kind: 'BOUNDARY', parentTopicId: 'r', memberIds: ['a', 'b'] },
        { id: 'aOnly', kind: 'BOUNDARY', parentTopicId: 'r', memberIds: ['a'] },
        { id: 'inner', kind: 'BOUNDARY', parentTopicId: 'a', memberIds: ['a1', 'a2'] },
      ],
    },
  );

  for (const layout of ['LOGIC_RIGHT', 'ORG_DOWN', 'MAP', 'TREE'] as const) {
    it(`${layout}: an outer boundary grows 8 past the inner ones, so outlines never share an edge`, () => {
      const { boundaries } = layoutMindMap(tree, layout);
      const rect = (id: string) => boundaries.find((b) => b.id === id)!.rect;
      const around = (outer: Rect, inner: Rect) => {
        expect(outer.x).toBeLessThanOrEqual(inner.x - 8);
        expect(outer.y).toBeLessThanOrEqual(inner.y - 8);
        expect(outer.x + outer.width).toBeGreaterThanOrEqual(inner.x + inner.width + 8);
        expect(outer.y + outer.height).toBeGreaterThanOrEqual(inner.y + inner.height + 8);
      };
      around(rect('aOnly'), rect('inner'));
      around(rect('outer'), rect('aOnly'));
      around(rect('outer'), rect('inner'));
    });
  }
});

describe('bounds', () => {
  it('contain relationship control points and summary brackets', () => {
    const tree = buildTree(nodes, 'r', {
      ranges,
      relationships: [
        {
          id: 'rel',
          fromTopicId: 'a',
          toTopicId: 'c',
          controls: [
            { dx: 0, dy: -5_000 },
            { dx: 3_000, dy: 0 },
          ],
        },
      ],
    });
    const { bounds, relationships, summaries } = layoutMindMap(tree, 'LOGIC_RIGHT');
    const points = [...relationships[0]!.points, ...summaries[0]!.bracket];
    for (let i = 0; i < points.length; i += 2) {
      expect(points[i]).toBeGreaterThanOrEqual(bounds.x);
      expect(points[i]).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(points[i + 1]).toBeGreaterThanOrEqual(bounds.y);
      expect(points[i + 1]).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
    expect(bounds.y).toBeLessThanOrEqual(-5_000);
  });
});

describe('ranges inside a floating subtree', () => {
  const floating: TopicNode[] = [
    node('r', null, 100, 40),
    { ...node('f', null, 100, 40), floatingPosition: { x: 5_000, y: 5_000 } },
    { ...node('f1', 'f'), orderKey: 'a0' },
    { ...node('f2', 'f'), orderKey: 'a1' },
    { ...node('f3', 'f'), orderKey: 'a2' },
    { ...node('fs', 'f', 60, 120), summaryId: 'fsum' },
  ];
  const tree = buildTree(floating, 'r', {
    ranges: [
      { id: 'fsum', kind: 'SUMMARY', parentTopicId: 'f', memberIds: ['f2', 'f3'], topicId: 'fs' },
      { id: 'fbd', kind: 'BOUNDARY', parentTopicId: 'f', memberIds: ['f1', 'f2'] },
    ],
  });

  for (const layout of ['LOGIC_RIGHT', 'ORG_DOWN'] as const) {
    it(`${layout}: lays out the summary and the boundary of a floating topic`, () => {
      const result = layoutMindMap(tree, layout);
      const box = (id: string) => result.boxes.get(id)!;
      const summary = box('fs');
      const down = layout === 'ORG_DOWN';
      expect(summary.side).toBe(down ? 'DOWN' : 'RIGHT');
      for (const member of ['f2', 'f3']) {
        if (down) expect(summary.y).toBeGreaterThanOrEqual(box(member).y + box(member).height + 24);
        else expect(summary.x).toBeGreaterThanOrEqual(box(member).x + box(member).width + 24);
      }
      expect(result.summaries.map((s) => s.id)).toEqual(['fsum']);
      const boundary = result.boundaries.find((b) => b.id === 'fbd')!.rect;
      for (const member of ['f1', 'f2']) {
        const b = box(member);
        expect(boundary.x).toBeLessThanOrEqual(b.x - 8);
        expect(boundary.y).toBeLessThanOrEqual(b.y - 8);
        expect(boundary.x + boundary.width).toBeGreaterThanOrEqual(b.x + b.width + 8);
        expect(boundary.y + boundary.height).toBeGreaterThanOrEqual(b.y + b.height + 8);
      }
      expect(result.connectors.some((c) => c.to === 'fs')).toBe(false);
    });
  }
});
