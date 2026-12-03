import { visibleTree } from '@board/mindmap-engine';
import { describe, expect, it } from 'vitest';

import { BOARD, summary, topic, treeOf } from '../test-fixtures';
import { navigateOutline, outlineChildren, outlineRows } from './outline-navigation';

/** Root → a (a1, a2, a3; summary s over a1..a2 with child s1), b; floating f (f1) and g. */
function tree() {
  const list = [
    topic(BOARD, null, 'a0'),
    topic('a', BOARD, 'a0', { side: 'RIGHT' }),
    topic('a1', 'a', 'a0'),
    topic('a2', 'a', 'a1'),
    topic('a3', 'a', 'a2'),
    topic('s', 'a', 'a9', { summaryId: 'sum' }),
    topic('s1', 's', 'a0'),
    topic('b', BOARD, 'a1', { side: 'RIGHT' }),
    topic('f', null, 'a0', { floatingPosition: { x: 0, y: 300 } }),
    topic('f1', 'f', 'a0'),
    topic('g', null, 'a1', { floatingPosition: { x: 0, y: -300 } }),
  ];
  return treeOf(Object.fromEntries(list.map((t) => [t.id, t])), {
    summaries: { sum: summary('sum', 'a', ['a1', 'a2'], 's') },
  });
}

describe('outline rows', () => {
  it('lists a summary topic after the last member of its summary', () => {
    expect(outlineChildren(tree(), 'a')).toEqual(['a1', 'a2', 's', 'a3']);
  });

  it('goes through the main tree, then the floating topics and their subtrees', () => {
    expect(outlineRows(tree())).toEqual([
      BOARD,
      'a',
      'a1',
      'a2',
      's',
      's1',
      'a3',
      'b',
      'f',
      'f1',
      'g',
    ]);
  });

  it('hides summary topics of folded parents', () => {
    const visible = visibleTree(tree(), new Set(['a']));
    expect(outlineRows(visible)).toEqual([BOARD, 'a', 'b', 'f', 'f1', 'g']);
  });

  it('navigates into a summary topic and from the main tree down to the floating topics', () => {
    const t = tree();
    expect(navigateOutline(t, 'a2', 'down')).toBe('s');
    expect(navigateOutline(t, 's', 'right')).toBe('s1');
    expect(navigateOutline(t, 's', 'left')).toBe('a');
    expect(navigateOutline(t, 'b', 'down')).toBe('f');
    expect(navigateOutline(t, 'f', 'left')).toBe('f');
  });
});
