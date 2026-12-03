import { beforeEach, describe, expect, it } from 'vitest';

import { useMindMapStore } from '../stores/mindmap-store';
import { BOARD, SESSION, snapshot, topic } from '../test-fixtures';
import {
  addSiblingTopic,
  indentTopic,
  insertParentTopic,
  moveTopicAmongSiblings,
  outdentTopic,
  toggleTopicCollapsed,
} from './mindmap-commands';
import { addBoundaryToSelection, addSummaryToSelection } from './structure-commands';

const store = () => useMindMapStore.getState();

/** Central → a (a1 → a1x, a2), b; focused on a. */
beforeEach(() => {
  store().start(
    SESSION,
    snapshot([
      topic('a', BOARD, 'a0', { side: 'RIGHT' }),
      topic('a1', 'a', 'a0'),
      topic('a1x', 'a1', 'a0'),
      topic('a2', 'a', 'a1'),
      topic('b', BOARD, 'a1', { side: 'LEFT' }),
    ]),
    [],
  );
  store().enterFocus('a');
});

const childrenOf = (id: string) =>
  Object.values(store().topics)
    .filter((t) => t.parentId === id)
    .map((t) => t.id);

describe('commands on the focus topic (it acts as the central topic)', () => {
  it('adds a child instead of a sibling', () => {
    expect(addSiblingTopic('a', 'after')).toBe(true);
    const added = store().primary!;
    expect(store().topics[added]?.parentId).toBe('a');
    expect(childrenOf(BOARD).sort()).toEqual(['a', 'b']);
    expect(store().editing?.id).toBe(added);
  });

  it('refuses edits that would move topics out of the focus', () => {
    expect(insertParentTopic('a')).toBe(false);
    expect(moveTopicAmongSiblings('a', 1)).toBe(false);
    expect(indentTopic('a')).toBe(false);
    expect(outdentTopic('a1')).toBe(false);
    expect(store().topics.a1?.parentId).toBe('a');
    // Deeper topics still move within the focus.
    expect(outdentTopic('a1x')).toBe(true);
    expect(store().topics.a1x?.parentId).toBe('a');
  });

  it('does not fold the focus topic', () => {
    toggleTopicCollapsed('a');
    expect(store().collapsed.has('a')).toBe(false);
  });

  it('adds no boundary or summary around the focus topic', () => {
    store().select(['a'], 'a');
    expect(addBoundaryToSelection()).toBe(false);
    expect(addSummaryToSelection()).toBe(false);
    expect(store().boundaries).toEqual({});
    expect(store().summaries).toEqual({});
  });

  it('works as before once the focus ends', () => {
    store().exitFocus();
    expect(addSiblingTopic('a', 'after')).toBe(true);
    expect(store().topics[store().primary!]?.parentId).toBe(BOARD);
  });
});
