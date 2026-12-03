import { addChild, removeTopics } from '@board/mindmap-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { BOARD, ids, relationship, SESSION, snapshot, topic, treeOf } from '../test-fixtures';
import { HISTORY_LIMIT, MindMapHistory, storeHistoryTarget } from './mindmap-history';

const store = () => useMindMapStore.getState();

let history: MindMapHistory;
let unsubscribe: () => void;

beforeEach(() => {
  store().start(
    SESSION,
    snapshot(
      [
        topic('a', BOARD, 'a0', { side: 'RIGHT' }),
        topic('a1', 'a', 'a0'),
        topic('b', BOARD, 'a1', { side: 'LEFT' }),
      ],
      { relationships: [relationship('r', 'a1', 'b')] },
    ),
    [],
  );
  history = new MindMapHistory(storeHistoryTarget());
  unsubscribe = subscribeMindMapChanges(
    ({ ids, previous, settingsPrevious, selectionPrevious, structure }) =>
      history.record(ids, previous, { settingsPrevious, selectionPrevious, structure }),
  );
});
afterEach(() => unsubscribe());

describe('MindMapHistory', () => {
  describe('focus (Ruling P8: a step entirely outside the focus leaves it, so the change is seen)', () => {
    it('leaves the focus when an undone or redone topic change is outside it', () => {
      store().rename('b', 'Renamed');
      store().enterFocus('a');
      expect(history.undo()).toBe('applied');
      expect(store().topics.b?.title).not.toBe('Renamed');
      expect(store().focusId).toBeNull();

      store().enterFocus('a');
      expect(history.redo()).toBe('applied');
      expect(store().topics.b?.title).toBe('Renamed');
      expect(store().focusId).toBeNull();
    });

    it('keeps the focus when the step is partly inside it', () => {
      store().updateTopics(['a1', 'b'], { note: 'n' });
      store().enterFocus('a');
      history.undo();
      expect(store().focusId).toBe('a');
      history.redo();
      expect(store().focusId).toBe('a');
    });

    it('keeps the focus when an undone topic deletion inside it comes back', () => {
      store().applyEdit(removeTopics(treeOf(store().topics), ['a1']));
      store().enterFocus('a');
      history.undo();
      expect(store().topics.a1).toBeDefined();
      expect(store().focusId).toBe('a');
    });

    it('leaves the focus for a boundary outside it, keeps it for a relationship touching it', () => {
      store().applyEdit({
        ranges: { add: [{ id: 'g', kind: 'BOUNDARY', parentTopicId: BOARD, memberIds: ['b'] }] },
        select: 'b',
        edit: false,
      });
      store().enterFocus('a');
      history.undo();
      expect(store().boundaries.g).toBeUndefined();
      expect(store().focusId).toBeNull();
      store().enterFocus('a');
      history.redo();
      expect(store().boundaries.g).toBeDefined();
      expect(store().focusId).toBeNull();

      // The relationship a1 → b is drawn (dashed) inside a focus on a.
      store().updateRelationship('r', { label: 'x' });
      store().enterFocus('a');
      history.undo();
      expect(store().relationships.r?.label).not.toBe('x');
      expect(store().focusId).toBe('a');
    });
  });

  it('does not record entering or leaving focus and zen', () => {
    store().enterFocus('a');
    store().setZen(true);
    expect(history.canUndo).toBe(false);
    store().select(['a1'], 'a1');
    store().applyEdit(addChild(treeOf(store().topics), 'a1', ids('new')));
    expect(history.canUndo).toBe(true);
    store().exitFocus();
    store().setZen(false);
    history.undo();
    expect(history.canUndo).toBe(false);
    expect(store().focusId).toBeNull();
  });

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
  it('makes a content change of several topics one step restoring all of them', () => {
    store().updateTopics(['a', 'a1'], { markers: ['priority-1'] });
    expect(store().topics.a?.markers).toEqual(['priority-1']);
    expect(store().topics.a1?.markers).toEqual(['priority-1']);

    expect(history.undo()).toBe('applied');
    expect(store().topics.a?.markers).toEqual([]);
    expect(store().topics.a1?.markers).toEqual([]);
    expect(history.canUndo).toBe(false);

    history.redo();
    expect(store().topics.a1?.markers).toEqual(['priority-1']);
  });

  it('undoes a theme switch', () => {
    store().updateSettings({ theme: 'dark' });
    store().updateSettings({ lineStyle: 'ELBOW', branchColoring: 'RAINBOW' });

    history.undo();
    expect(store().settings).toMatchObject({
      theme: 'dark',
      lineStyle: 'CURVED',
      branchColoring: 'NONE',
    });
    history.undo();
    expect(store().settings?.theme).toBe('default');
    history.redo();
    expect(store().settings?.theme).toBe('dark');
  });

  it('undoes a spacing change back to NORMAL', () => {
    store().updateSettings({ spacing: 'COMPACT', fontFamily: 'SERIF' });
    expect(store().settings).toMatchObject({ spacing: 'COMPACT', fontFamily: 'SERIF' });

    history.undo();
    expect(store().settings).toMatchObject({ spacing: 'NORMAL', fontFamily: 'SANS' });
    history.redo();
    expect(store().settings).toMatchObject({ spacing: 'COMPACT', fontFamily: 'SERIF' });
  });

  it('blocks undoing a style change someone else overwrote', () => {
    store().updateTopics(['a'], { style: { bold: true } });
    store().applyAuthoritative([
      topic('a', BOARD, 'a0', { side: 'RIGHT', style: { italic: true }, version: 2 }),
    ]);
    expect(history.undo()).toBe('blocked');
  });

  it('undoes a topic delete together with the relationships it took, and redoes both', () => {
    store().applyEdit(removeTopics(treeOf(store().topics), ['a']));
    expect(store().relationships.r).toBeUndefined();

    expect(history.undo()).toBe('applied');
    expect(store().topics.a1).toBeDefined();
    expect(store().relationships.r).toMatchObject({ fromTopicId: 'a1', toTopicId: 'b' });

    expect(history.redo()).toBe('applied');
    expect(store().topics.a1).toBeUndefined();
    expect(store().relationships.r).toBeUndefined();
  });

  it('undoes a relationship change; blocked when someone else changed the relationship since', () => {
    store().updateRelationship('r', { label: 'Mine' });
    expect(history.undo()).toBe('applied');
    expect(store().relationships.r?.label).toBe('');

    history.redo();
    store().applyAuthoritative([], null, {
      relationships: [relationship('r', 'a1', 'b', { label: 'Theirs', version: 2 })],
    });
    expect(history.undo()).toBe('blocked');
    expect(store().relationships.r?.label).toBe('Theirs');
  });
});
