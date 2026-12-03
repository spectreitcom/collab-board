import { describe, expect, it } from 'vitest';

import { layoutMindMap } from './layout/index.js';
import { navigate, navigateFloating } from './navigation.js';
import { buildTree, visibleTree } from './tree.js';
import type { MindMapLayoutKind, MindMapTree, TopicNode, TopicSide } from './types.js';

function node(
  id: string,
  parentId: string | null,
  orderKey: string,
  side: TopicSide | null = null,
) {
  return { id, parentId, orderKey, side, width: 100, height: 40 } satisfies TopicNode;
}

// root → A(A1, A2, A3), B(B1), C
const tree = buildTree(
  [
    node('root', null, 'a0'),
    node('A', 'root', 'a0', 'RIGHT'),
    node('B', 'root', 'a1', 'LEFT'),
    node('C', 'root', 'a2', 'RIGHT'),
    node('A1', 'A', 'a0'),
    node('A2', 'A', 'a1'),
    node('A3', 'A', 'a2'),
    node('B1', 'B', 'a0'),
  ],
  'root',
);

function go(kind: MindMapLayoutKind, from: string, dir: 'up' | 'down' | 'left' | 'right') {
  return navigate(tree, layoutMindMap(tree, kind), from, dir);
}

type Row = [from: string, dir: 'up' | 'down' | 'left' | 'right', to: string];

const tables: Record<MindMapLayoutKind, Row[]> = {
  LOGIC_LEFT: [
    ['root', 'left', 'A'],
    ['root', 'right', 'root'],
    ['A', 'left', 'A2'],
    ['A', 'right', 'root'],
    ['A', 'down', 'B'],
    ['B', 'up', 'A'],
    ['A3', 'down', 'B1'],
    ['A1', 'right', 'A'],
    ['A1', 'left', 'A1'],
  ],
  TREE: [
    ['root', 'right', 'A'], // first child
    ['root', 'down', 'A'], // next box below
    ['root', 'up', 'root'],
    ['root', 'left', 'root'],
    ['A', 'right', 'A1'],
    ['A', 'left', 'root'],
    ['A', 'down', 'A1'],
    ['A1', 'up', 'A'],
    ['A3', 'down', 'B'],
    ['B', 'up', 'A3'],
    ['B1', 'down', 'C'],
    ['C', 'down', 'C'],
    ['C', 'right', 'C'],
    ['A2', 'left', 'A'],
    ['A1', 'right', 'A1'],
  ],
  LOGIC_RIGHT: [
    ['root', 'right', 'A'], // A and B are equally far from the centre: the earlier one wins
    ['root', 'left', 'root'],
    ['root', 'up', 'root'],
    ['A', 'right', 'A2'], // middle child
    ['A', 'left', 'root'],
    ['A', 'down', 'B'],
    ['A', 'up', 'A'],
    ['B', 'up', 'A'],
    ['B', 'down', 'C'],
    ['C', 'down', 'C'],
    ['A1', 'down', 'A2'],
    ['A3', 'down', 'B1'], // same level only: B1 is level 2, next in y order
    ['A3', 'up', 'A2'],
    ['A1', 'up', 'A1'],
    ['A1', 'left', 'A'],
    ['A1', 'right', 'A1'],
  ],
  MAP: [
    ['root', 'right', 'A'], // A and C on the right; A is nearest to the centre
    ['root', 'left', 'B'],
    ['root', 'up', 'root'],
    ['A', 'down', 'C'],
    ['C', 'up', 'A'],
    ['A', 'up', 'A'],
    ['A', 'left', 'root'],
    ['A', 'right', 'A2'],
    ['B', 'left', 'B1'], // left side: left means the child
    ['B', 'right', 'root'],
    ['B', 'down', 'B'], // B is alone on the left
    ['B1', 'right', 'B'],
    ['A2', 'left', 'A'],
  ],
  ORG_DOWN: [
    ['root', 'down', 'A'], // A and B are equally far from the centre: the earlier one wins
    ['root', 'left', 'root'],
    ['A', 'down', 'A2'],
    ['A', 'up', 'root'],
    ['A', 'right', 'B'],
    ['B', 'left', 'A'],
    ['B', 'right', 'C'],
    ['C', 'right', 'C'],
    ['A1', 'right', 'A2'],
    ['A3', 'right', 'B1'], // no sibling right of A3 at its level: next topic in x order
    ['A1', 'up', 'A'],
    ['A1', 'left', 'A1'],
  ],
};

describe('navigate', () => {
  for (const kind of Object.keys(tables) as MindMapLayoutKind[]) {
    describe(kind, () => {
      it.each(tables[kind])('%s %s -> %s', (from, dir, to) => {
        expect(go(kind, from, dir)).toBe(to);
      });
    });
  }

  it('stays put for unknown topics', () => {
    expect(go('MAP', 'ghost', 'right')).toBe('ghost');
  });
});

describe('navigate across levels', () => {
  // root → A(A1), B, C: nothing of A1's level lies below it, so the nearest other topic wins
  const sparse = buildTree(
    [
      node('root', null, 'a0'),
      node('A', 'root', 'a0', 'RIGHT'),
      node('B', 'root', 'a1', 'RIGHT'),
      node('C', 'root', 'a2', 'RIGHT'),
      node('A1', 'A', 'a0'),
    ],
    'root',
  );
  // root → A, B(B1): A is on a different level than B1
  const deep = buildTree(
    [
      node('root', null, 'a0'),
      node('A', 'root', 'a0', 'RIGHT'),
      node('B', 'root', 'a1', 'RIGHT'),
      node('B1', 'B', 'a0'),
    ],
    'root',
  );
  type Key = 'up' | 'down' | 'left' | 'right';
  const rows: Array<[MindMapLayoutKind, MindMapTree, string, Key, string]> = [
    ['LOGIC_RIGHT', sparse, 'A1', 'down', 'B'],
    ['LOGIC_RIGHT', sparse, 'A1', 'up', 'A1'],
    ['LOGIC_RIGHT', deep, 'B1', 'up', 'A'],
    ['MAP', sparse, 'A1', 'down', 'B'],
    ['MAP', deep, 'B1', 'up', 'A'],
    ['ORG_DOWN', sparse, 'A1', 'right', 'B'],
    ['ORG_DOWN', sparse, 'A1', 'left', 'A1'],
    ['ORG_DOWN', deep, 'B1', 'left', 'A'],
  ];

  it.each(rows)('%s: %#: %s %s -> %s', (kind, tree, from, dir, to) => {
    expect(navigate(tree, layoutMindMap(tree, kind), from, dir)).toBe(to);
  });
});

describe('navigate with summaries and floating topics', () => {
  // r → a, b, c; summary s1 (topic s) over b..c; floating f (right of the map) and g (left of it).
  const structured = buildTree(
    [
      node('r', null, 'a0'),
      node('a', 'r', 'a0'),
      node('b', 'r', 'a1'),
      node('c', 'r', 'a2'),
      node('b1', 'b', 'a0'),
      { ...node('s', 'r', 'a0'), summaryId: 's1' },
      { ...node('f', null, 'a0'), floatingPosition: { x: 2_000, y: 50 } },
      node('f1', 'f', 'a0'),
      { ...node('g', null, 'a1'), floatingPosition: { x: -2_000, y: 0 } },
    ],
    'r',
    {
      ranges: [
        { id: 's1', kind: 'SUMMARY', parentTopicId: 'r', memberIds: ['b', 'c'], topicId: 's' },
      ],
    },
  );

  const goS = (kind: MindMapLayoutKind, from: string, dir: 'up' | 'down' | 'left' | 'right') =>
    navigate(structured, layoutMindMap(structured, kind), from, dir);

  it('enters the summary topic outwards from the last member', () => {
    expect(goS('LOGIC_RIGHT', 'c', 'right')).toBe('s');
    expect(goS('ORG_DOWN', 'c', 'down')).toBe('s');
    expect(goS('TREE', 'c', 'right')).toBe('s');
  });

  it('prefers the children of a member, and other members do not enter the summary', () => {
    expect(goS('LOGIC_RIGHT', 'b', 'right')).toBe('b1');
    expect(goS('LOGIC_RIGHT', 'a', 'right')).toBe('a');
  });

  it('goes back from the summary topic to the last member', () => {
    expect(goS('LOGIC_RIGHT', 's', 'left')).toBe('c');
    expect(goS('ORG_DOWN', 's', 'up')).toBe('c');
    expect(goS('TREE', 's', 'left')).toBe('c');
  });

  it('keeps summary topics and floating topics out of the ordinary neighbours', () => {
    expect(goS('LOGIC_RIGHT', 'a', 'down')).toBe('b');
    expect(goS('LOGIC_RIGHT', 'b', 'down')).toBe('c');
    expect(goS('LOGIC_RIGHT', 'c', 'down')).toBe('c');
    expect(goS('TREE', 'c', 'down')).toBe('c');
    expect(goS('LOGIC_RIGHT', 'f1', 'up')).toBe('f1');
    expect(goS('LOGIC_RIGHT', 'r', 'right')).toBe('b');
  });

  it('moves inside a floating subtree like in the main tree', () => {
    expect(goS('LOGIC_RIGHT', 'f', 'right')).toBe('f1');
    expect(goS('LOGIC_RIGHT', 'f1', 'left')).toBe('f');
    expect(goS('LOGIC_RIGHT', 'f', 'left')).toBe('f');
  });

  it('Mod+Arrow reaches the nearest floating topic in that direction', () => {
    const layout = layoutMindMap(structured, 'MAP');
    expect(navigateFloating(structured, layout, 'r', 'right')).toBe('f');
    expect(navigateFloating(structured, layout, 'r', 'left')).toBe('g');
    expect(navigateFloating(structured, layout, 'r', 'up')).toBe('r');
    expect(navigateFloating(structured, layout, 'f1', 'left')).toBe('r');
    expect(navigateFloating(structured, layout, 'g', 'right')).toBe('r');
  });
});

describe('navigate into a summary past the last member’s subtree', () => {
  // r → a, b, c; c → c1, c2; c2 → c2a, c2b. Summary s1 (topic s) over b..c.
  const nodes: TopicNode[] = [
    node('r', null, 'a0'),
    node('a', 'r', 'a0', 'RIGHT'),
    node('b', 'r', 'a1', 'RIGHT'),
    node('c', 'r', 'a2', 'RIGHT'),
    node('c1', 'c', 'a0'),
    node('c2', 'c', 'a1'),
    node('c2a', 'c2', 'a0'),
    node('c2b', 'c2', 'a1'),
    { ...node('s', 'r', 'a0'), summaryId: 's1' },
  ];
  const deep = buildTree(nodes, 'r', {
    ranges: [
      { id: 's1', kind: 'SUMMARY', parentTopicId: 'r', memberIds: ['b', 'c'], topicId: 's' },
    ],
  });
  const goDeep = (
    kind: MindMapLayoutKind,
    from: string,
    dir: 'up' | 'down' | 'left' | 'right',
    folded: readonly string[] = [],
  ) => {
    const visible = visibleTree(deep, new Set(folded));
    return navigate(visible, layoutMindMap(visible, kind), from, dir);
  };

  for (const kind of ['LOGIC_RIGHT', 'MAP', 'TREE'] as const) {
    it(`${kind}: the last member's children come first`, () => {
      expect(['c1', 'c2']).toContain(goDeep(kind, 'c', 'right'));
    });

    it(`${kind}: the end of the last member's last-child chain enters the summary`, () => {
      expect(goDeep(kind, 'c2b', 'right')).toBe('s');
      expect(goDeep(kind, 's', 'left')).toBe('c');
    });

    it(`${kind}: other leaves of the last member's subtree do not`, () => {
      expect(goDeep(kind, 'c2a', 'right')).toBe('c2a');
      expect(goDeep(kind, 'c1', 'right')).toBe('c1');
    });

    it(`${kind}: a folded last member enters the summary directly`, () => {
      expect(goDeep(kind, 'c', 'right', ['c'])).toBe('s');
      expect(goDeep(kind, 'c2', 'right', ['c2'])).toBe('s');
    });
  }
});
