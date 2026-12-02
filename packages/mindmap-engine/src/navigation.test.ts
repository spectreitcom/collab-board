import { describe, expect, it } from 'vitest';

import { layoutMindMap } from './layout/index.js';
import { navigate } from './navigation.js';
import { buildTree } from './tree.js';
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
