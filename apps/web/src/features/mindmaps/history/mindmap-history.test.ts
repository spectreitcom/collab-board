import { addChild, removeTopics } from '@board/mindmap-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { BOARD, ids, SESSION, snapshot, topic, treeOf } from '../test-fixtures';
import { HISTORY_LIMIT, MindMapHistory, storeHistoryTarget } from './mindmap-history';

const store = () => useMindMapStore.getState();

let history: MindMapHistory;
let unsubscribe: () => void;

beforeEach(() => {
  store().start(
    SESSION,
    snapshot([topic('a', BOARD, 'a0', { side: 'RIGHT' }), topic('a1', 'a', 'a0')]),
    [],
  );
  history = new MindMapHistory(storeHistoryTarget());
  unsubscribe = subscribeMindMapChanges(({ ids, previous, settingsPrevious, selectionPrevious }) =>
    history.record(ids, previous, { settingsPrevious, selectionPrevious }),
  );
});
afterEach(() => unsubscribe());

describe('MindMapHistory', () => {
  it('undoes an added child and restores the selection, redo re-adds it with the same id', () => {
    store().select(['a'], 'a');
    store().applyEdit(addChild(treeOf(store().topics), 'a', ids('new')));
    store().stopEditing();
    expect(history.canUndo).toBe(true);

    expect(history.undo()).toBe('applied');
    expect(store().topics.new).toBeUndefined();
    expect(store().selection).toEqual(['a']);
    expect(store().primary).toBe('a');
    expect(history.canUndo).toBe(false);

    expect(history.redo()).toBe('applied');
    expect(store().topics.new).toMatchObject({ id: 'new', parentId: 'a' });
    expect(store().selection).toEqual(['new']);
    expect(store().editing).toBeNull();
  });

  it('restores a removed subtree', () => {
    store().applyEdit(removeTopics(treeOf(store().topics), ['a']));
    expect(store().topics.a1).toBeUndefined();

    history.undo();
    expect(store().topics.a).toBeDefined();
    expect(store().topics.a1?.parentId).toBe('a');
  });

  it('makes each rename one step', () => {
    store().rename('a', 'One');
    store().rename('a', 'Two');

    history.undo();
    expect(store().topics.a?.title).toBe('One');
    history.undo();
    expect(store().topics.a?.title).toBe('a');
  });

  it('undoes a layout change', () => {
    store().setLayout('ORG_DOWN');
    history.undo();
    expect(store().settings?.layout).toBe('MAP');
    history.redo();
    expect(store().settings?.layout).toBe('ORG_DOWN');
  });

  it('never records folding', () => {
    store().toggleCollapsed('a');
    expect(history.canUndo).toBe(false);
  });

  it('is blocked when someone else changed the topic since', () => {
    store().rename('a', 'Mine');
    store().applyAuthoritative([topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Theirs' })]);

    expect(history.undo()).toBe('blocked');
    expect(store().topics.a?.title).toBe('Theirs');
  });

  it('keeps at most HISTORY_LIMIT steps and clears redo on a new change', () => {
    for (let i = 0; i <= HISTORY_LIMIT; i++) store().rename('a', `t${i}`);
    let undone = 0;
    while (history.undo() === 'applied') undone++;
    expect(undone).toBe(HISTORY_LIMIT);
    expect(store().topics.a?.title).toBe('t0');

    store().rename('a', 'fresh');
    expect(history.canRedo).toBe(false);
  });
});
