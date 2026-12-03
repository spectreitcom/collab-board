import { describe, expect, it } from 'vitest';

import {
  addBoundary,
  addChild,
  addFloating,
  addSibling,
  addSummary,
  attach,
  detach,
  indent,
  insertParent,
  moveAmongSiblings,
  moveFloating,
  moveTo,
  outdent,
  removeTopicKeepChildren,
  removeTopics,
  type TreeEdit,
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

describe('tied and long order keys', () => {
  /** root → A(A1, A2, A3) with A1 and A2 tied on 'a0'. */
  function tiedTree(extra: TopicNode[] = []): MindMapTree {
    return buildTree(
      [
        node('root', null, 'a0'),
        node('A', 'root', 'a0', 'RIGHT'),
        node('A1', 'A', 'a0'),
        node('A2', 'A', 'a0'),
        node('A3', 'A', 'a1'),
        ...extra,
      ],
      'root',
    );
  }

  /** Applies an edit's keys to `parent`'s children and returns their order; keys must be unique. */
  function orderAfter(tree: MindMapTree, edit: TreeEdit, parent: string): string[] {
    const keys = new Map<string, string>();
    for (const id of tree.children.get(parent)!) keys.set(id, tree.nodes.get(id)!.orderKey);
    for (const m of edit.move ?? []) if (m.parentId === parent) keys.set(m.id, m.orderKey);
    for (const a of edit.add ?? []) if (a.parentId === parent) keys.set(a.id, a.orderKey);
    for (const id of edit.remove ?? []) keys.delete(id);
    expect(new Set(keys.values()).size).toBe(keys.size);
    return [...keys].sort((x, y) => (x[1] < y[1] ? -1 : 1)).map(([id]) => id);
  }

  it('addSibling between tied topics re-keys the group', () => {
    const tree = tiedTree();
    const edit = addSibling(tree, 'A1', ids('n'), 'after');
    expect(orderAfter(tree, edit, 'A')).toEqual(['A1', 'n', 'A2', 'A3']);
    expect(edit.move!.map((m) => m.id).sort()).toEqual(['A1', 'A2', 'A3']);
    expect(edit.move!.every((m) => m.parentId === 'A')).toBe(true);
  });

  it('moveAmongSiblings next to tied topics does not throw', () => {
    const tree = tiedTree();
    expect(orderAfter(tree, moveAmongSiblings(tree, 'A3', -1), 'A')).toEqual(['A1', 'A3', 'A2']);
    expect(orderAfter(tree, moveAmongSiblings(tree, 'A1', 1), 'A')).toEqual(['A2', 'A1', 'A3']);
  });

  it('moveTo between tied topics re-keys the target group', () => {
    const tree = tiedTree([node('B', 'root', 'a1', 'LEFT')]);
    const edit = moveTo(tree, 'B', { parentId: 'A', index: 1 })!;
    expect(orderAfter(tree, edit, 'A')).toEqual(['A1', 'B', 'A2', 'A3']);
  });

  it('removeTopicKeepChildren between tied neighbours re-keys the group', () => {
    const tree = buildTree(
      [
        node('root', null, 'a0'),
        node('A', 'root', 'a0', 'RIGHT'),
        node('P', 'A', 'a0'),
        node('Q', 'A', 'a0'),
        node('P1', 'P', 'a0'),
        node('P2', 'P', 'a1'),
      ],
      'root',
    );
    expect(orderAfter(tree, removeTopicKeepChildren(tree, 'P'), 'A')).toEqual(['P1', 'P2', 'Q']);
  });

  it('rebalances when the new key would be too long', () => {
    const long = 'a' + 'V'.repeat(40) + '0';
    const tree = buildTree(
      [
        node('root', null, 'a0'),
        node('A', 'root', 'a0', 'RIGHT'),
        node('A1', 'A', long),
        node('A2', 'A', long + 'V'),
      ],
      'root',
    );
    const edit = addSibling(tree, 'A1', ids('n'), 'after');
    expect(orderAfter(tree, edit, 'A')).toEqual(['A1', 'n', 'A2']);
    for (const m of edit.move ?? []) expect(m.orderKey.length).toBeLessThanOrEqual(32);
    expect(edit.add![0]!.orderKey.length).toBeLessThanOrEqual(32);
  });

  it('removeTopics selects a neighbour on the same side of the root', () => {
    const tree = buildTree(
      [
        node('root', null, 'a0'),
        node('R1', 'root', 'a0', 'RIGHT'),
        node('L1', 'root', 'a1', 'LEFT'),
        node('R2', 'root', 'a2', 'RIGHT'),
      ],
      'root',
    );
    expect(removeTopics(tree, ['R1']).select).toBe('R2');
    expect(removeTopics(tree, ['R2']).select).toBe('R1');
    expect(removeTopics(tree, ['L1']).select).toBe('R2');
  });
});

/** root → A(A1, A2, A3), B; summary S (topic Stopic) over A1..A2; floating F(F1). */
function structured(): MindMapTree {
  return buildTree(
    [
      node('root', null, 'a0'),
      node('A', 'root', 'a0', 'RIGHT'),
      node('B', 'root', 'a1', 'LEFT'),
      node('A1', 'A', 'a0'),
      node('A2', 'A', 'a1'),
      node('A3', 'A', 'a2'),
      { ...node('Stopic', 'A', 'a0'), summaryId: 'S' },
      { ...node('F', null, 'a0'), floatingPosition: { x: 500, y: 500 } },
      node('F1', 'F', 'a0'),
    ],
    'root',
    {
      ranges: [
        {
          id: 'S',
          kind: 'SUMMARY',
          parentTopicId: 'A',
          memberIds: ['A1', 'A2'],
          topicId: 'Stopic',
        },
      ],
    },
  );
}

describe('addBoundary / addSummary', () => {
  it('expands the selection to its min..max span', () => {
    expect(addBoundary(structured(), ['A3', 'A1'], 'bd')).toEqual({
      ranges: {
        add: [{ id: 'bd', kind: 'BOUNDARY', parentTopicId: 'A', memberIds: ['A1', 'A2', 'A3'] }],
      },
      select: 'A3',
      edit: false,
    });
  });

  it('adds a summary with its summary topic and starts editing it', () => {
    const edit = addSummary(structured(), ['A2', 'A3'], 'sum', 'topic')!;
    expect(edit.ranges).toEqual({
      add: [
        {
          id: 'sum',
          kind: 'SUMMARY',
          parentTopicId: 'A',
          memberIds: ['A2', 'A3'],
          topicId: 'topic',
        },
      ],
    });
    expect(edit.add).toEqual([
      { id: 'topic', parentId: 'A', orderKey: 'a0', side: null, title: '', summaryId: 'sum' },
    ]);
    expect(edit).toMatchObject({ select: 'topic', edit: true });
  });

  it('in MAP (the default) refuses root children of both sides', () => {
    const tree = structured(); // A: RIGHT, B: LEFT
    expect(addBoundary(tree, ['A', 'B'], 'bd')).toBeNull();
    expect(addBoundary(tree, ['A', 'B'], 'bd', 'MAP')).toBeNull();
    expect(addSummary(tree, ['B', 'A'], 'sum', 'topic', 'MAP')).toBeNull();
    expect(addBoundary(tree, ['A', 'B'], 'bd', 'LOGIC_RIGHT')!.ranges!.add![0]!.memberIds).toEqual([
      'A',
      'B',
    ]);
    expect(addSummary(tree, ['A', 'B'], 'sum', 'topic', 'ORG_DOWN')).not.toBeNull();
  });

  it('gives a summary over root children the side of its first member', () => {
    const edit = addSummary(structured(), ['B'], 'sum', 'topic')!;
    expect(edit.add![0]).toMatchObject({ parentId: 'root', side: 'LEFT' });
  });

  it('returns null for non-siblings, the root, summary topics, floating topics and empty selections', () => {
    const tree = structured();
    expect(addSummary(tree, ['A1', 'B'], 'sum', 'topic')).toBeNull();
    expect(addBoundary(tree, ['A1', 'B'], 'bd')).toBeNull();
    expect(addSummary(tree, ['root'], 'sum', 'topic')).toBeNull();
    expect(addBoundary(tree, ['A1', 'Stopic'], 'bd')).toBeNull();
    expect(addBoundary(tree, ['F'], 'bd')).toBeNull();
    expect(addBoundary(tree, ['F1'], 'bd')).not.toBeNull();
    expect(addBoundary(tree, [], 'bd')).toBeNull();
    expect(addBoundary(tree, ['nope'], 'bd')).toBeNull();
  });
});

describe('structure edits with summary and floating topics', () => {
  it('moveTo returns null for the root, cycles and summary topics', () => {
    const tree = structured();
    expect(moveTo(tree, 'root', { parentId: 'A', index: 0 })).toBeNull();
    expect(moveTo(tree, 'A', { parentId: 'A1', index: 0 })).toBeNull();
    expect(moveTo(tree, 'Stopic', { parentId: 'B', index: 0 })).toBeNull();
    expect(moveTo(tree, 'F', { parentId: 'F1', index: 0 })).toBeNull();
  });

  it('detaches a topic into a floating topic at a position', () => {
    expect(detach(structured(), 'A3', { x: 10, y: 20 })).toEqual({
      move: [
        {
          id: 'A3',
          parentId: null,
          orderKey: 'a2',
          side: null,
          floatingPosition: { x: 10, y: 20 },
        },
      ],
      select: 'A3',
      edit: false,
    });
  });

  it('does not detach the root, summary topics, floating topics or unknown ids', () => {
    const tree = structured();
    for (const id of ['root', 'Stopic', 'F', 'nope'])
      expect(detach(tree, id, { x: 0, y: 0 })).toBeNull();
  });

  it('attaches a floating topic under a parent and clears its position', () => {
    const edit = attach(structured(), 'F', 'root', 0)!;
    expect(edit.move![0]).toMatchObject({ id: 'F', parentId: 'root', floatingPosition: null });
    expect(edit.move![0]!.side).toBe('LEFT');
    expect(attach(structured(), 'A1', 'B', 0)).toBeNull();
    expect(attach(structured(), 'F', 'F1', 0)).toBeNull();
  });

  it('adds an empty floating topic at a position after the other floating topics, and edits it', () => {
    expect(addFloating(structured(), 'N', { x: -30, y: 40 })).toEqual({
      add: [
        {
          id: 'N',
          parentId: null,
          orderKey: 'a1',
          side: null,
          title: '',
          floatingPosition: { x: -30, y: 40 },
        },
      ],
      select: 'N',
      edit: true,
    });
    expect(addFloating(fixture(), 'N', { x: 0, y: 0 }).add![0]!.orderKey).toBe('a0');
  });

  it('moves a floating topic to a new position; null for other topics', () => {
    expect(moveFloating(structured(), 'F', { x: 1, y: 2 })).toEqual({
      move: [
        { id: 'F', parentId: null, orderKey: 'a0', side: null, floatingPosition: { x: 1, y: 2 } },
      ],
      select: 'F',
      edit: false,
    });
    for (const id of ['root', 'A1', 'F1', 'Stopic', 'nope'])
      expect(moveFloating(structured(), id, { x: 0, y: 0 })).toBeNull();
  });

  it('does not move a floating topic dropped back at its position', () => {
    expect(moveFloating(structured(), 'F', { x: 500, y: 500 })).toBeNull();
  });

  it('leaves summary topics alone in sibling edits', () => {
    const tree = structured();
    const noopEdit = { select: 'Stopic', edit: false };
    expect(addSibling(tree, 'Stopic', ids('n'), 'after')).toEqual(noopEdit);
    expect(insertParent(tree, 'Stopic', ids('n'))).toEqual(noopEdit);
    expect(moveAmongSiblings(tree, 'Stopic', 1)).toEqual(noopEdit);
    expect(indent(tree, 'Stopic')).toEqual(noopEdit);
    expect(outdent(tree, 'Stopic')).toEqual(noopEdit);
    expect(removeTopicKeepChildren(tree, 'Stopic')).toEqual(noopEdit);
  });

  it('does not outdent the children of a floating topic', () => {
    expect(outdent(structured(), 'F1')).toEqual({ select: 'F1', edit: false });
  });

  it('selects the root after removing a floating topic and the parent after removing a summary topic', () => {
    expect(removeTopics(structured(), ['F'])).toMatchObject({ remove: ['F'], select: 'root' });
    expect(removeTopics(structured(), ['Stopic'])).toMatchObject({
      remove: ['Stopic'],
      select: 'A',
    });
  });
});
