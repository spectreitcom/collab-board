import { DEFAULT_MAP_APPEARANCE, TOPIC_TITLE_MAX_LENGTH } from '@board/contracts';
import {
  addChild,
  addSibling,
  addSummary,
  detach,
  insertParent,
  moveTo,
  removeTopicKeepChildren,
  removeTopics,
} from '@board/mindmap-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BOARD,
  boundary,
  ids,
  relationship,
  SESSION,
  snapshot,
  summary,
  topic,
  treeOf,
} from '../test-fixtures';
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

describe('useMindMapStore structure', () => {
  const start = () =>
    store().start(
      SESSION,
      snapshot(
        [
          topic('a', BOARD, 'a0', { side: 'RIGHT' }),
          topic('c1', 'a', 'a1'),
          topic('c2', 'a', 'a2'),
          topic('c3', 'a', 'a3'),
          topic('s', 'a', 'a0', { summaryId: 'sum' }),
          topic('s1', 's', 'a0'),
          topic('b', BOARD, 'a1', { side: 'LEFT' }),
        ],
        {
          relationships: [relationship('r', 'c1', 'b'), relationship('r2', 's1', 'b')],
          boundaries: [boundary('g', 'a', ['c1', 'c2'])],
          summaries: [summary('sum', 'a', ['c2', 'c3'], 's')],
        },
      ),
      [],
    );
  const tree = () => treeOf(store().topics, store());

  it('starts with the snapshot relationships, boundaries and summaries', () => {
    start();
    expect(Object.keys(store().relationships)).toEqual(['r', 'r2']);
    expect(store().boundaries.g?.memberIds).toEqual(['c1', 'c2']);
    expect(store().summaries.sum?.topicId).toBe('s');
  });

  it('removing a topic takes its relationships and shrinks the ranges, reported as one change', () => {
    start();
    store().applyEdit(removeTopics(tree(), ['c2']));

    expect(store().relationships.r).toBeDefined();
    expect(store().boundaries.g?.memberIds).toEqual(['c1']);
    expect(store().summaries.sum?.memberIds).toEqual(['c3']);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.structure?.ids).toEqual({
      relationships: [],
      boundaries: ['g'],
      summaries: ['sum'],
    });
    expect(changes[0]!.structure?.previous.boundaries.g?.memberIds).toEqual(['c1', 'c2']);
  });

  it('a range left without members is deleted; a summary takes its summary topic subtree', () => {
    start();
    store().applyEdit(removeTopics(tree(), ['c2', 'c3']));

    expect(store().summaries.sum).toBeUndefined();
    expect(store().topics.s).toBeUndefined();
    expect(store().topics.s1).toBeUndefined();
    expect(store().relationships.r2).toBeUndefined();
    expect(changes[0]!.ids).toEqual(expect.arrayContaining(['c2', 'c3', 's', 's1']));
  });

  it('deleting a summary topic deletes its summary, and removing a summary its topic', () => {
    start();
    store().applyEdit(removeTopics(tree(), ['s']));
    expect(store().summaries.sum).toBeUndefined();
    expect(store().topics.s1).toBeUndefined();

    start();
    store().applyEdit({ ranges: { remove: ['sum'] }, select: 'a', edit: false });
    expect(store().topics.s).toBeUndefined();
    expect(store().topics.s1).toBeUndefined();
    expect(store().boundaries.g).toBeDefined();
  });

  it('moving a member to another parent shrinks the range; removing the parent deletes its ranges', () => {
    start();
    store().applyEdit(moveTo(tree(), 'c1', { parentId: 'b', index: 0 })!);
    expect(store().boundaries.g?.memberIds).toEqual(['c2']);

    store().applyEdit(removeTopics(tree(), ['a']));
    expect(store().boundaries).toEqual({});
    expect(store().summaries).toEqual({});
    expect(store().relationships.r).toBeDefined();
    expect(store().relationships.r2).toBeUndefined();
  });

  it('a topic added between members joins the range (S12); one added outside does not', () => {
    start();
    store().applyEdit(addSibling(tree(), 'c1', () => 'n1', 'after'));
    expect(store().boundaries.g?.memberIds).toEqual(['c1', 'n1', 'c2']);
    expect(store().summaries.sum?.memberIds).toEqual(['c2', 'c3']);
    expect(changes[0]!.structure?.ids.boundaries).toEqual(['g']);

    store().applyEdit(addSibling(tree(), 'c3', () => 'n2', 'after'));
    expect(store().summaries.sum?.memberIds).toEqual(['c2', 'c3']);
  });

  it('inserting a parent over an inner member keeps the range, the new parent joins (S12)', () => {
    start();
    store().applyEdit({
      ranges: {
        add: [{ id: 'all', kind: 'BOUNDARY', parentTopicId: 'a', memberIds: ['c1', 'c2', 'c3'] }],
      },
      select: 'c2',
      edit: false,
    });
    store().applyEdit(insertParent(tree(), 'c2', () => 'p'));
    expect(store().boundaries.all?.memberIds).toEqual(['c1', 'p', 'c3']);
    // The new parent takes the place of the member it wraps at the end of a range too (S12b).
    expect(store().boundaries.g?.memberIds).toEqual(['c1', 'p']);
    expect(store().summaries.sum?.memberIds).toEqual(['p', 'c3']);
  });

  it('inserting a parent over the first, last or only member puts the new parent in its place (S12b)', () => {
    start();
    store().applyEdit({
      ranges: {
        add: [
          { id: 'all', kind: 'BOUNDARY', parentTopicId: 'a', memberIds: ['c1', 'c2', 'c3'] },
          { id: 'one', kind: 'BOUNDARY', parentTopicId: 'a', memberIds: ['c3'] },
        ],
      },
      select: 'c1',
      edit: false,
    });
    store().applyEdit(insertParent(tree(), 'c1', () => 'p1'));
    expect(store().boundaries.all?.memberIds).toEqual(['p1', 'c2', 'c3']);
    expect(store().boundaries.g?.memberIds).toEqual(['p1', 'c2']);

    store().applyEdit(insertParent(tree(), 'c3', () => 'p3'));
    expect(store().boundaries.all?.memberIds).toEqual(['p1', 'c2', 'p3']);
    expect(store().boundaries.one?.memberIds).toEqual(['p3']);
    expect(store().summaries.sum?.memberIds).toEqual(['c2', 'p3']);
    expect(store().topics.s).toBeDefined();
    expect(store().topics.s1).toBeDefined();
  });

  it('moving a wrapped member back out while removing its parent takes the parent place (S12c)', () => {
    start();
    store().applyEdit(insertParent(tree(), 'c1', () => 'p1'));
    expect(store().boundaries.g?.memberIds).toEqual(['p1', 'c2']);
    store().applyEdit({
      move: [{ id: 'c1', parentId: 'a', orderKey: 'a1', side: null }],
      remove: ['p1'],
      select: 'c1',
      edit: false,
    });
    expect(store().topics.c1?.parentId).toBe('a');
    expect(store().boundaries.g?.memberIds).toEqual(['c1', 'c2']);
  });

  it('inserting a parent over the only member of a summary keeps the summary and its topic (S12b)', () => {
    start();
    store().applyEdit({ ranges: { remove: ['sum'] }, select: 'a', edit: false });
    store().applyEdit(addSummary(tree(), ['c2'], 'one', 't')!);
    store().applyEdit(addChild(tree(), 't', () => 't1'));
    store().applyEdit(insertParent(tree(), 'c2', () => 'p'));
    expect(store().summaries.one?.memberIds).toEqual(['p']);
    expect(store().topics.t).toBeDefined();
    expect(store().topics.t1?.parentId).toBe('t');
  });

  it('a topic moved in between members joins (S12); reordering a sibling into a range splits it', () => {
    start();
    store().applyEdit(moveTo(tree(), 'b', { parentId: 'a', index: 1 })!);
    expect(store().boundaries.g?.memberIds).toEqual(['c1', 'b', 'c2']);

    start();
    store().applyEdit(moveTo(tree(), 'c3', { parentId: 'a', index: 1 })!);
    expect(store().boundaries.g?.memberIds).toEqual(['c1']);
  });

  it('refuses a summary added without its summary topic, changing nothing', () => {
    start();
    expect(() =>
      store().applyEdit({
        ranges: { add: [{ id: 'bad', kind: 'SUMMARY', parentTopicId: 'a', memberIds: ['c1'] }] },
        select: 'c1',
        edit: false,
      }),
    ).toThrow('Summary bad has no summary topic');
    expect(store().summaries.bad).toBeUndefined();
    expect(changes).toEqual([]);
  });

  it('adds relationships and ranges from an edit, and a summary topic with its summary', () => {
    start();
    store().applyEdit({
      relationships: {
        add: [
          {
            id: 'new-r',
            fromTopicId: 'c3',
            toTopicId: 'b',
            controls: [
              { dx: 1, dy: 2 },
              { dx: 3, dy: 4 },
            ],
          },
        ],
      },
      ranges: { add: [{ id: 'new-g', kind: 'BOUNDARY', parentTopicId: 'a', memberIds: ['c3'] }] },
      select: 'c3',
      edit: false,
    });
    expect(store().relationships['new-r']).toMatchObject({
      label: '',
      startArrow: 'NONE',
      endArrow: 'ARROW',
      version: 1,
      deletedAt: null,
    });
    expect(store().boundaries['new-g']).toMatchObject({ title: '', memberIds: ['c3'] });

    store().applyEdit(addSummary(tree(), ['c1'], 'sum2', 't2')!);
    expect(store().topics.t2).toMatchObject({ summaryId: 'sum2', parentId: 'a' });
    expect(store().summaries.sum2).toMatchObject({ topicId: 't2', memberIds: ['c1'] });
    expect(store().editing).toEqual({ id: 't2' });
  });

  it('detaching a topic sets its floating position', () => {
    start();
    store().applyEdit(detach(tree(), 'c3', { x: 10, y: 20 })!);
    expect(store().topics.c3).toMatchObject({ parentId: null, floatingPosition: { x: 10, y: 20 } });
    expect(store().summaries.sum?.memberIds).toEqual(['c2']);
  });

  it('restoring states leaves out relationships whose endpoint is gone', () => {
    start();
    const r = store().relationships.r!;
    store().applyEdit(removeTopics(tree(), ['c1']));
    store().applyAuthoritative([
      { ...topic('b', BOARD, 'a1'), deletedAt: '2026-12-02T12:00:00.000Z' },
    ]);

    store().restoreStates(new Map([['c1', topic('c1', 'a', 'a1')]]), {
      structure: { relationships: new Map([['r', r]]) },
    });
    expect(store().topics.c1).toBeDefined();
    expect(store().relationships.r).toBeUndefined();
  });

  it('applies and acknowledges server states of structure objects', () => {
    start();
    store().applyAuthoritative([], null, {
      relationships: [relationship('r', 'c1', 'b', { label: 'x', version: 2 })],
      boundaries: [boundary('g', 'a', ['c1'], { deletedAt: '2026-12-02T12:00:00.000Z' })],
    });
    expect(store().relationships.r?.label).toBe('x');
    expect(store().boundaries.g).toBeUndefined();

    store().updateRelationship('r', { label: 'local' });
    store().acknowledge([], null, {
      relationships: [relationship('r', 'c1', 'b', { version: 3 })],
    });
    expect(store().relationships.r).toMatchObject({ label: 'local', version: 3 });
  });

  it('selects a relationship or a boundary instead of topics, and topics instead of them', () => {
    start();
    store().selectStructure({ kind: 'relationships', id: 'r' });
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: 'r' });
    expect(store().selection).toEqual([]);
    expect(store().primary).toBeNull();

    store().selectStructure({ kind: 'boundaries', id: 'g' });
    expect(store().structureSelection).toEqual({ kind: 'boundaries', id: 'g' });

    store().select(['c1'], 'c1');
    expect(store().structureSelection).toBeNull();
    expect(store().selection).toEqual(['c1']);

    // Unknown objects are not selected.
    store().selectStructure({ kind: 'relationships', id: 'missing' });
    expect(store().structureSelection).toBeNull();
    expect(store().selection).toEqual(['c1']);
  });

  it('keeps a selected relationship over changes and drops it with the relationship, falling back to the root', () => {
    start();
    store().selectStructure({ kind: 'relationships', id: 'r' });
    store().rename('c2', 'Renamed');
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: 'r' });
    expect(store().selection).toEqual([]);

    store().applyAuthoritative([], null, {
      relationships: [relationship('r', 'c1', 'b', { deletedAt: '2026-12-02T12:00:00.000Z' })],
    });
    expect(store().structureSelection).toBeNull();
    expect(store().selection).toEqual([BOARD]);
  });
});

describe('focus and zen (per-tab view state, never reported as changes)', () => {
  it('enters focus on a topic, keeping the selection inside it or selecting the focus topic', () => {
    store().select(['a2'], 'a2');
    store().enterFocus('a');
    expect(store().focusId).toBe('a');
    expect(store().selection).toEqual(['a2']);

    store().select(['b'], 'b');
    store().exitFocus();
    store().enterFocus('a1');
    expect(store().focusId).toBe('a1');
    expect(store().selection).toEqual(['a1']);
    expect(store().primary).toBe('a1');
    expect(changes).toEqual([]);
  });

  it('does not focus the central topic or an unknown topic', () => {
    store().enterFocus('a');
    store().enterFocus(BOARD);
    expect(store().focusId).toBeNull();
    store().enterFocus('missing');
    expect(store().focusId).toBeNull();
  });

  it('keeps the selection inside the focus', () => {
    store().enterFocus('a');
    store().select(['b', 'a1'], 'b');
    expect(store().selection).toEqual(['a1']);
    expect(store().primary).toBe('a1');
    store().select(['b'], 'b');
    expect(store().selection).toEqual(['a']);
    expect(store().primary).toBe('a');
  });

  it('exits focus when the focus topic is deleted locally or by someone else', () => {
    store().enterFocus('a1');
    store().applyEdit(removeTopics(treeOf(store().topics), ['a1']));
    expect(store().focusId).toBeNull();
    expect(store().topics.a1).toBeUndefined();

    store().enterFocus('a');
    store().applyAuthoritative([{ ...store().topics.a!, deletedAt: '2026-12-03T12:00:00.000Z' }]);
    expect(store().focusId).toBeNull();
    expect(store().selection).toEqual([BOARD]);
  });

  it('falls back to the focus topic when the selection inside it is deleted by someone else', () => {
    store().enterFocus('a');
    store().select(['a2'], 'a2');
    store().applyAuthoritative([{ ...store().topics.a2!, deletedAt: '2026-12-03T12:00:00.000Z' }]);
    expect(store().focusId).toBe('a');
    expect(store().selection).toEqual(['a']);
  });

  it('hands a selection inside a folded focus topic to it when focus ends', () => {
    store().toggleCollapsed('a1');
    store().enterFocus('a1');
    store().select(['a2'], 'a2');
    store().exitFocus();
    expect(store().focusId).toBeNull();
    expect(store().selection).toEqual(['a1']);
  });

  it('turns zen on and off; start and reset leave focus and zen', () => {
    store().setZen(true);
    store().enterFocus('a');
    expect(store().zen).toBe(true);
    store().setZen(false);
    expect(store().zen).toBe(false);
    store().setZen(true);
    store().start(SESSION, snapshot([topic('a', BOARD, 'a0')]), []);
    expect(store().zen).toBe(false);
    expect(store().focusId).toBeNull();
    expect(changes).toEqual([]);
  });
});
