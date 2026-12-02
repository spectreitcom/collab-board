import { DEFAULT_MAP_APPEARANCE, TOPIC_TITLE_MAX_LENGTH } from '@board/contracts';
import { addChild, removeTopicKeepChildren, removeTopics } from '@board/mindmap-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BOARD, ids, SESSION, snapshot, topic, treeOf } from '../test-fixtures';
import {
  isFolded,
  type MindMapChange,
  subscribeMindMapChanges,
  useMindMapStore,
} from './mindmap-store';

const store = () => useMindMapStore.getState();

let changes: MindMapChange[];
let unsubscribe: () => void;

beforeEach(() => {
  store().start(
    SESSION,
    snapshot([
      topic('a', BOARD, 'a0', { side: 'RIGHT' }),
      topic('a1', 'a', 'a0'),
      topic('a2', 'a1', 'a0'),
      topic('b', BOARD, 'a1', { side: 'LEFT' }),
    ]),
    ['b'],
  );
  changes = [];
  unsubscribe = subscribeMindMapChanges((change) => changes.push(change));
});
afterEach(() => unsubscribe());

describe('useMindMapStore', () => {
  it('starts with the root selected and the given topics collapsed', () => {
    expect(store().selection).toEqual([BOARD]);
    expect(store().primary).toBe(BOARD);
    expect(store().collapsed).toEqual(new Set(['b']));
    expect(store().settings?.layout).toBe('MAP');
    expect(store().view).toBe('map');
  });

  it('applies an added topic, selects it and starts editing', () => {
    const edit = addChild(treeOf(store().topics), 'a', ids('new'));
    store().applyEdit(edit);

    expect(store().topics.new).toMatchObject({
      parentId: 'a',
      boardId: BOARD,
      title: '',
      createdBy: SESSION.userId,
    });
    expect(store().selection).toEqual(['new']);
    expect(store().primary).toBe('new');
    expect(store().editing).toEqual({ id: 'new' });
    expect(changes).toHaveLength(1);
    expect(changes[0]!.ids).toEqual(['new']);
    // `previous` is the state before: the new topic did not exist.
    expect(changes[0]!.previous.new).toBeUndefined();
    expect(changes[0]!.previous.a?.title).toBe('a');
    expect(changes[0]!.selectionPrevious).toEqual({ selection: [BOARD], primary: BOARD });
  });

  it('removes descendants too and reports the previous state of each', () => {
    const before = store().topics;
    store().applyEdit(removeTopics(treeOf(before), ['a']));

    expect(Object.keys(store().topics).sort()).toEqual([BOARD, 'b'].sort());
    expect(store().selection).toEqual(['b']);
    expect(store().editing).toBeNull();
    const [change] = changes;
    expect([...change!.ids].sort()).toEqual(['a', 'a1', 'a2']);
    for (const id of ['a', 'a1', 'a2']) expect(change!.previous[id]).toBe(before[id]);
  });

  it('moves children and removes the topic when keeping children', () => {
    store().applyEdit(removeTopicKeepChildren(treeOf(store().topics), 'a1'));

    expect(store().topics.a1).toBeUndefined();
    expect(store().topics.a2?.parentId).toBe('a');
    expect([...changes[0]!.ids].sort()).toEqual(['a1', 'a2']);
  });

  it('renames a topic once per change', () => {
    store().rename('a', 'Renamed');
    store().rename('a', 'Renamed');

    expect(store().topics.a?.title).toBe('Renamed');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.previous.a?.title).toBe('a');
  });

  it('truncates long titles without splitting a surrogate pair', () => {
    // A 4-byte emoji is two UTF-16 code units; it straddles the length limit here.
    store().rename('a', `${'x'.repeat(TOPIC_TITLE_MAX_LENGTH - 1)}😀tail`);
    const title = store().topics.a!.title;
    expect(title).toBe('x'.repeat(TOPIC_TITLE_MAX_LENGTH - 1));
    expect(title.length).toBeLessThanOrEqual(TOPIC_TITLE_MAX_LENGTH);

    store().rename('a', `${'y'.repeat(TOPIC_TITLE_MAX_LENGTH - 2)}😀tail`);
    expect(store().topics.a!.title).toBe(`${'y'.repeat(TOPIC_TITLE_MAX_LENGTH - 2)}😀`);
  });

  it('reports layout changes with the previous settings', () => {
    store().setLayout('ORG_DOWN');

    expect(store().settings?.layout).toBe('ORG_DOWN');
    expect(changes).toEqual([
      expect.objectContaining({
        ids: [],
        settingsPrevious: { layout: 'MAP', ...DEFAULT_MAP_APPEARANCE, version: 1 },
      }),
    ]);
  });

  it('folds without reporting a change and moves a hidden selection to the folded topic', () => {
    store().select(['a2'], 'a2');
    store().toggleCollapsed('a');

    expect(store().collapsed.has('a')).toBe(true);
    expect(store().selection).toEqual(['a']);
    store().toggleCollapsed('a');
    expect(store().collapsed.has('a')).toBe(false);
    expect(changes).toEqual([]);
  });

  it('unfolds folded ancestors for the search only, and folds them again when it ends', () => {
    store().toggleCollapsed('a');
    store().toggleCollapsed('a1');
    store().revealForSearch('a2');
    expect(store().searchRevealed).toEqual(new Set(['a', 'a1']));
    expect(isFolded(store(), 'a')).toBe(false);
    expect(store().collapsed).toEqual(new Set(['a', 'a1', 'b']));
    store().select(['a2'], 'a2');

    store().endSearchReveal();
    expect(store().searchRevealed.size).toBe(0);
    expect(isFolded(store(), 'a')).toBe(true);
    // The outermost folded ancestor is the one still drawn.
    expect(store().selection).toEqual(['a']);
    expect(changes).toEqual([]);
  });

  it('folding a branch the search unfolded ends that unfold; edits inside keep it', () => {
    store().toggleCollapsed('a');
    store().revealForSearch('a2');
    store().toggleCollapsed('a');
    expect(isFolded(store(), 'a')).toBe(true);
    expect(store().collapsed.has('a')).toBe(true);

    store().revealForSearch('a2');
    store().keepSearchReveal(['a2']);
    expect(store().searchRevealed.size).toBe(0);
    expect(store().collapsed.has('a')).toBe(false);
  });

  it('keeps a search unfold when a topic inside it was deleted (looked up in the previous states)', () => {
    store().toggleCollapsed('a');
    store().revealForSearch('a1');
    const previous = store().topics;
    store().applyEdit(removeTopics(treeOf(store().topics), ['a1'], 'MAP'));
    store().keepSearchReveal(['a1', 'a2'], previous);
    expect(store().collapsed.has('a')).toBe(false);
  });

  it('applies server state without reporting it, dropping soft-deleted topics', () => {
    store().select(['a2'], 'a2');
    store().applyAuthoritative(
      [
        topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Server', version: 2 }),
        topic('a2', 'a1', 'a0', { deletedAt: '2026-12-02T11:00:00.000Z', version: 2 }),
      ],
      { layout: 'LOGIC_RIGHT', ...DEFAULT_MAP_APPEARANCE, version: 2 },
    );

    expect(store().topics.a?.title).toBe('Server');
    expect(store().topics.a2).toBeUndefined();
    expect(store().settings).toEqual({
      layout: 'LOGIC_RIGHT',
      ...DEFAULT_MAP_APPEARANCE,
      version: 2,
    });
    expect(store().selection).toEqual([BOARD]);
    expect(changes).toEqual([]);
  });

  it('acknowledges server metadata without replacing local content', () => {
    store().rename('a', 'Local');
    changes = [];
    store().acknowledge(
      [
        topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Sent', version: 3, updatedBy: BOARD }),
        topic('gone', BOARD, 'a5', { version: 2 }),
      ],
      { layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE, version: 4 },
    );

    expect(store().topics.a).toMatchObject({ title: 'Local', version: 3, updatedBy: BOARD });
    expect(store().topics.gone).toBeUndefined();
    expect(store().settings).toEqual({ layout: 'MAP', ...DEFAULT_MAP_APPEARANCE, version: 4 });
    expect(changes).toEqual([]);
  });

  it('removes local descendants when restoring a topic as absent and reports them', () => {
    const before = store().topics;
    store().restoreStates(new Map([['a1', null]]));

    expect(store().topics.a1).toBeUndefined();
    expect(store().topics.a2).toBeUndefined();
    expect([...changes[0]!.ids].sort()).toEqual(['a1', 'a2']);
    expect(changes[0]!.previous.a2).toBe(before.a2);
  });

  it('selects, edits and switches views', () => {
    store().select(['a', 'b', 'missing'], 'b');
    expect(store().selection).toEqual(['a', 'b']);
    expect(store().primary).toBe('b');

    store().startEditing('a', 'x');
    expect(store().editing).toEqual({ id: 'a', initialText: 'x' });
    expect(store().selection).toEqual(['a']);
    store().stopEditing();
    expect(store().editing).toBeNull();

    store().setView('outline');
    expect(store().view).toBe('outline');
  });
  it('updates the content of several topics in one reported change', () => {
    const before = store().topics;
    store().updateTopics(['a', 'b', 'missing'], { labels: ['x'] });

    expect(store().topics.a?.labels).toEqual(['x']);
    expect(store().topics.b?.labels).toEqual(['x']);
    expect(changes).toHaveLength(1);
    expect([...changes[0]!.ids].sort()).toEqual(['a', 'b']);
    expect(changes[0]!.previous.a).toBe(before.a);
  });

  it('computes changes per topic and skips no-op updates', () => {
    store().updateTopics(['a', 'b'], (t) => ({ note: `${t.id}!` }));
    expect(store().topics.a?.note).toBe('a!');
    expect(store().topics.b?.note).toBe('b!');

    changes = [];
    store().updateTopics(['a'], { note: 'a!' });
    expect(changes).toEqual([]);
  });

  it('reports appearance changes with the previous settings', () => {
    store().updateSettings({ theme: 'business', lineStyle: 'STRAIGHT' });
    expect(store().settings).toMatchObject({ theme: 'business', lineStyle: 'STRAIGHT' });
    expect(changes).toHaveLength(1);
    expect(changes[0]!.settingsPrevious?.theme).toBe('default');

    changes = [];
    store().updateSettings({ theme: 'business' });
    expect(changes).toEqual([]);
  });

  it('never changes a side when the layout switches', () => {
    const sides = () => Object.values(store().topics).map((t) => [t.id, t.side]);
    const before = sides();
    for (const layout of ['LOGIC_RIGHT', 'LOGIC_LEFT', 'ORG_DOWN', 'TREE', 'MAP'] as const) {
      store().updateSettings({ layout });
      expect(sides()).toEqual(before);
    }
    expect(changes.every((change) => change.ids.length === 0)).toBe(true);
  });
});
