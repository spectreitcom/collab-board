import { describe, expect, it } from 'vitest';

import {
  addChild,
  addSibling,
  indent,
  insertParent,
  moveAmongSiblings,
  moveTo,
  outdent,
  removeTopicKeepChildren,
  removeTopics,
} from './structure.js';
import { buildTree } from './tree.js';
import type { MindMapTree, TopicNode, TopicSide } from './types.js';

function node(
  id: string,
  parentId: string | null,
  orderKey: string,
  side: TopicSide | null = null,
) {
  return { id, parentId, orderKey, side, width: 100, height: 40 } satisfies TopicNode;
}

/** root → A(A1, A2) RIGHT, B LEFT */
function fixture(extra: TopicNode[] = []): MindMapTree {
  return buildTree(
    [
      node('root', null, 'a0'),
      node('A', 'root', 'a0', 'RIGHT'),
      node('B', 'root', 'a1', 'LEFT'),
      node('A1', 'A', 'a0'),
      node('A2', 'A', 'a1'),
      ...extra,
    ],
    'root',
  );
}

const ids = (...values: string[]) => {
  let i = 0;
  return () => values[i++]!;
};

describe('addChild', () => {
  it('appends the child after the last one', () => {
    const edit = addChild(fixture(), 'A', ids('n'));
    expect(edit.add).toHaveLength(1);
    expect(edit.add![0]).toMatchObject({ id: 'n', parentId: 'A', side: null, title: '' });
    expect(edit.add![0]!.orderKey > 'a1').toBe(true);
    expect(edit).toMatchObject({ select: 'n', edit: true });
  });

  it('gives the first child of an empty topic a key', () => {
    expect(addChild(fixture(), 'A1', ids('n')).add![0]!.orderKey).toBe('a0');
  });

  it('puts a root child on the side with fewer topics', () => {
    // RIGHT: A, A1, A2 (3); LEFT: B (1)
    expect(addChild(fixture(), 'root', ids('n')).add![0]!.side).toBe('LEFT');
  });

  it('sends a root child to the right on a tie', () => {
    const tree = buildTree(
      [node('root', null, 'a0'), node('A', 'root', 'a0', 'RIGHT'), node('B', 'root', 'a1', 'LEFT')],
      'root',
    );
    expect(addChild(tree, 'root', ids('n')).add![0]!.side).toBe('RIGHT');
  });
});

describe('addSibling', () => {
  it('adds after, between the topic and its next sibling', () => {
    const [added] = addSibling(fixture(), 'A1', ids('n'), 'after').add!;
    expect(added).toMatchObject({ parentId: 'A', side: null });
    expect(added!.orderKey > 'a0' && added!.orderKey < 'a1').toBe(true);
  });

  it('adds before, between the previous sibling and the topic', () => {
    const [added] = addSibling(fixture(), 'A2', ids('n'), 'before').add!;
    expect(added!.orderKey > 'a0' && added!.orderKey < 'a1').toBe(true);
  });

  it('adds before the first and after the last sibling', () => {
    expect(addSibling(fixture(), 'A1', ids('n'), 'before').add![0]!.orderKey < 'a0').toBe(true);
    expect(addSibling(fixture(), 'A2', ids('n'), 'after').add![0]!.orderKey > 'a1').toBe(true);
  });

  it('adds a child when called on the root', () => {
    const edit = addSibling(fixture(), 'root', ids('n'), 'after');
    expect(edit.add![0]).toMatchObject({ parentId: 'root' });
  });

  it('keeps a new root child on the side of its neighbour', () => {
    const edit = addSibling(fixture(), 'B', ids('n'), 'before');
    expect(edit.add![0]).toMatchObject({ parentId: 'root', side: 'LEFT' });
    expect(edit.add![0]!.orderKey > 'a0' && edit.add![0]!.orderKey < 'a1').toBe(true);
  });
});

describe('insertParent', () => {
  it('takes the place and side of the topic, which becomes its only child', () => {
    const edit = insertParent(fixture(), 'A', ids('n'));
    expect(edit.add).toEqual([
      { id: 'n', parentId: 'root', orderKey: 'a0', side: 'RIGHT', title: '' },
    ]);
    expect(edit.move).toEqual([{ id: 'A', parentId: 'n', orderKey: 'a0', side: null }]);
    expect(edit).toMatchObject({ select: 'n', edit: true });
  });

  it('does nothing on the root', () => {
    expect(insertParent(fixture(), 'root', ids('n'))).toEqual({ select: 'root', edit: false });
  });
});

describe('moveAmongSiblings', () => {
  it('moves a topic below its next sibling', () => {
    const edit = moveAmongSiblings(fixture(), 'A1', 1);
    expect(edit.move).toHaveLength(1);
    expect(edit.move![0]!.orderKey > 'a1').toBe(true);
    expect(edit).toMatchObject({ select: 'A1', edit: false });
  });

  it('moves a topic above its previous sibling', () => {
    const edit = moveAmongSiblings(fixture(), 'A2', -1);
    expect(edit.move![0]!.orderKey < 'a0').toBe(true);
  });

  it('does nothing at the ends', () => {
    expect(moveAmongSiblings(fixture(), 'A1', -1).move).toBeUndefined();
    expect(moveAmongSiblings(fixture(), 'A2', 1).move).toBeUndefined();
  });

  it('moves within a side group in MAP', () => {
    const tree = fixture([node('C', 'root', 'a2', 'RIGHT')]);
    // root children: A(R) B(L) C(R); C moves up past A, skipping B on the other side
    const edit = moveAmongSiblings(tree, 'C', -1);
    expect(edit.move![0]!.orderKey < 'a0').toBe(true);
    expect(edit.move![0]!.side).toBe('RIGHT');
    // B is the only LEFT child: nowhere to go
    expect(moveAmongSiblings(tree, 'B', -1).move).toBeUndefined();
    expect(moveAmongSiblings(tree, 'B', 1).move).toBeUndefined();
    // the first right child cannot move up
    expect(moveAmongSiblings(tree, 'A', -1).move).toBeUndefined();
  });

  it('ignores sides in other layouts', () => {
    const edit = moveAmongSiblings(fixture(), 'B', -1, 'LOGIC_RIGHT');
    expect(edit.move![0]!.orderKey < 'a0').toBe(true);
  });
});

describe('indent and outdent', () => {
  it('indent makes the topic the last child of its previous sibling', () => {
    const edit = indent(fixture(), 'A2');
    expect(edit.move).toHaveLength(1);
    expect(edit.move![0]).toMatchObject({ id: 'A2', parentId: 'A1', side: null, orderKey: 'a0' });
  });

  it('indent appends after existing children', () => {
    const tree = fixture([node('A1x', 'A1', 'a0')]);
    const edit = indent(tree, 'A2');
    expect(edit.move![0]!.parentId).toBe('A1');
    expect(edit.move![0]!.orderKey > 'a0').toBe(true);
  });

  it('indent does nothing without a previous sibling', () => {
    expect(indent(fixture(), 'A1')).toEqual({ select: 'A1', edit: false });
    expect(indent(fixture(), 'root')).toEqual({ select: 'root', edit: false });
  });

  it('outdent puts the topic after its parent', () => {
    const edit = outdent(fixture([node('A3', 'root', 'a2', 'RIGHT')]), 'A1');
    expect(edit.move![0]).toMatchObject({ id: 'A1', parentId: 'root', side: 'RIGHT' });
    expect(edit.move![0]!.orderKey > 'a0' && edit.move![0]!.orderKey < 'a1').toBe(true);
  });

  it('outdent below the root level leaves the side empty', () => {
    const tree = fixture([node('A1x', 'A1', 'a0')]);
    expect(outdent(tree, 'A1x').move![0]).toMatchObject({ parentId: 'A', side: null });
  });

  it('outdent does nothing for root children', () => {
    expect(outdent(fixture(), 'A')).toEqual({ select: 'A', edit: false });
  });
});

describe('moveTo', () => {
  it('moves a topic to an index under another parent', () => {
    const edit = moveTo(fixture(), 'B', { parentId: 'A', index: 1 })!;
    expect(edit.move![0]).toMatchObject({ id: 'B', parentId: 'A', side: null });
    expect(edit.move![0]!.orderKey > 'a0' && edit.move![0]!.orderKey < 'a1').toBe(true);
  });

  it('ignores the moved topic when reordering within the same parent', () => {
    const edit = moveTo(fixture(), 'A1', { parentId: 'A', index: 1 })!;
    expect(edit.move![0]!.orderKey > 'a1').toBe(true);
  });

  it('clamps the index', () => {
    const edit = moveTo(fixture(), 'B', { parentId: 'A', index: 99 })!;
    expect(edit.move![0]!.orderKey > 'a1').toBe(true);
  });

  it('uses the given side for root children', () => {
    const edit = moveTo(fixture(), 'A1', { parentId: 'root', index: 0, side: 'LEFT' })!;
    expect(edit.move![0]).toMatchObject({ parentId: 'root', side: 'LEFT' });
  });

  it('keeps the current side of a root child, else picks the lighter side', () => {
    expect(moveTo(fixture(), 'B', { parentId: 'root', index: 0 })!.move![0]!.side).toBe('LEFT');
    // A1 left A: RIGHT holds A, A2 (2), LEFT holds B (1)
    expect(moveTo(fixture(), 'A1', { parentId: 'root', index: 0 })!.move![0]!.side).toBe('LEFT');
  });

  it('returns null for the root, itself, descendants and unknown targets', () => {
    expect(moveTo(fixture(), 'root', { parentId: 'A', index: 0 })).toBeNull();
    expect(moveTo(fixture(), 'A', { parentId: 'A', index: 0 })).toBeNull();
    expect(moveTo(fixture(), 'A', { parentId: 'A1', index: 0 })).toBeNull();
    expect(moveTo(fixture(), 'A', { parentId: 'nope', index: 0 })).toBeNull();
  });
});

describe('removeTopics', () => {
  it('lists only topmost ids and selects the next sibling', () => {
    expect(removeTopics(fixture(), ['A', 'A1'])).toEqual({
      remove: ['A'],
      select: 'B',
      edit: false,
    });
  });

  it('selects the previous sibling when there is no next one', () => {
    expect(removeTopics(fixture(), ['A2']).select).toBe('A1');
  });

  it('selects the parent when there are no siblings left', () => {
    expect(removeTopics(fixture(), ['A1', 'A2']).select).toBe('A');
    expect(removeTopics(fixture(), ['B']).select).toBe('A');
  });

  it('skips removed siblings when selecting', () => {
    expect(removeTopics(fixture(), ['A1', 'A2']).remove).toEqual(['A1', 'A2']);
    expect(removeTopics(fixture(), ['A', 'B']).select).toBe('root');
  });

  it('never removes the root', () => {
    expect(removeTopics(fixture(), ['root'])).toEqual({ select: 'root', edit: false });
    expect(removeTopics(fixture(), ['root', 'B']).remove).toEqual(['B']);
  });
});

describe('removeTopicKeepChildren', () => {
  it('promotes the children in order between the neighbours', () => {
    const tree = fixture([node('C', 'root', 'a2', 'RIGHT')]);
    const edit = removeTopicKeepChildren(tree, 'A');
    expect(edit.remove).toEqual(['A']);
    expect(edit.move!.map((m) => m.id)).toEqual(['A1', 'A2']);
    const [first, second] = edit.move!;
    expect(first).toMatchObject({ parentId: 'root', side: 'RIGHT' });
    expect(second).toMatchObject({ parentId: 'root', side: 'RIGHT' });
    expect(first!.orderKey < second!.orderKey && second!.orderKey < 'a1').toBe(true);
    expect(edit.select).toBe('A1');
  });

  it('puts promoted topics between the removed topic and its next sibling', () => {
    const tree = fixture([node('A1x', 'A1', 'a0'), node('A1y', 'A1', 'a1')]);
    const edit = removeTopicKeepChildren(tree, 'A1');
    expect(edit.move).toHaveLength(2);
    expect(edit.move![0]).toMatchObject({ id: 'A1x', parentId: 'A', side: null });
    expect(edit.move![1]!.orderKey < 'a1').toBe(true);
  });

  it('removes a leaf like removeTopics', () => {
    expect(removeTopicKeepChildren(fixture(), 'A2')).toEqual({
      remove: ['A2'],
      select: 'A1',
      edit: false,
    });
  });

  it('does nothing on the root', () => {
    expect(removeTopicKeepChildren(fixture(), 'root')).toEqual({ select: 'root', edit: false });
  });
});
