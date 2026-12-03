import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MindMapHistory, storeHistoryTarget } from '../history/mindmap-history';
import { useMindMapHistoryStore } from '../history/connect-mindmap-history';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { BOARD, boundary, relationship, SESSION, snapshot, summary, topic } from '../test-fixtures';
import {
  copySelectionTo,
  cutSelectionTo,
  duplicateSelection,
  pasteFrom,
} from './clipboard-commands';
import { MINDMAP_CLIPBOARD_MIME } from './mindmap-clipboard';

const store = () => useMindMapStore.getState();

function transfer(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getData: (type: string) => data.get(type) ?? '',
    setData: (type: string, value: string) => void data.set(type, value),
  };
}

const OTHER = '22222222-2222-4222-8222-222222222222';

/** Map A: Central → a (styled, with a note and labels) → a1, a2; boundary over a1..a2; relationship a1 → a2. */
function startMapA(canEdit = true) {
  store().start(
    { ...SESSION, canEdit },
    snapshot(
      [
        topic('a', BOARD, 'a0', {
          side: 'RIGHT',
          title: 'Alpha',
          note: 'A note',
          labels: ['x', 'y'],
          markers: ['flag-red'],
          style: { fill: '#00ff00', italic: true, shape: 'ELLIPSE' },
        }),
        topic('a1', 'a', 'a0', { title: 'A1' }),
        topic('a2', 'a', 'a1', { title: 'A2' }),
        topic('b', BOARD, 'a1', { side: 'LEFT', title: 'Beta' }),
      ],
      {
        relationships: [relationship('r', 'a1', 'a2', { label: 'rel', startArrow: 'ARROW' })],
        boundaries: [boundary('g', 'a', ['a1', 'a2'], { title: 'Group' })],
      },
    ),
    [],
  );
}

function startMapB(canEdit = true) {
  const root = { ...topic(OTHER, null, 'a0', { title: 'B root' }), boardId: OTHER };
  store().start(
    { boardId: OTHER, userId: SESSION.userId, canEdit },
    {
      ...snapshot([]),
      boardId: OTHER,
      topics: [root, { ...topic('x', OTHER, 'a0', { side: 'RIGHT', title: 'X' }), boardId: OTHER }],
    },
    [],
  );
}

let history: MindMapHistory;
let changes: number;
let unsubscribe: () => void;

beforeEach(() => {
  history = new MindMapHistory(storeHistoryTarget());
  changes = 0;
  unsubscribe = subscribeMindMapChanges(({ ids, previous, selectionPrevious, structure }) => {
    changes++;
    history.record(ids, previous, { selectionPrevious, structure });
  });
  useMindMapHistoryStore.getState().set({ notice: null });
});
afterEach(() => unsubscribe());

const childrenOf = (id: string) => Object.values(store().topics).filter((t) => t.parentId === id);

describe('clipboard commands', () => {
  it('round-trips a styled topic with its note, labels, markers and structure', () => {
    startMapA();
    store().select(['a'], 'a');
    const data = transfer();
    expect(copySelectionTo(data)).toBe(true);
    store().select(['b'], 'b');
    expect(pasteFrom(data)).toBe(true);

    const [copy] = childrenOf('b');
    expect(copy).toMatchObject({
      title: 'Alpha',
      note: 'A note',
      labels: ['x', 'y'],
      markers: ['flag-red'],
      style: { fill: '#00ff00', italic: true, shape: 'ELLIPSE' },
      side: null,
    });
    expect(copy!.id).not.toBe('a');
    expect(store().selection).toEqual([copy!.id]);
    const pastedChildren = childrenOf(copy!.id).map((t) => t.id);
    expect(pastedChildren).toHaveLength(2);
    const pastedBoundary = Object.values(store().boundaries).find((x) => x.id !== 'g');
    expect(pastedBoundary).toMatchObject({ parentTopicId: copy!.id, title: 'Group' });
    const pastedRelationship = Object.values(store().relationships).find((x) => x.id !== 'r');
    expect(pastedRelationship).toMatchObject({ label: 'rel', startArrow: 'ARROW' });
    expect(pastedChildren).toContain(pastedRelationship!.fromTopicId);
  });

  it('pastes a branch of map A into map B, and undo removes every pasted topic in one step', () => {
    startMapA();
    store().select(['a'], 'a');
    const data = transfer();
    copySelectionTo(data);

    startMapB();
    store().select(['x'], 'x');
    const before = Object.keys(store().topics).length;
    changes = 0;
    expect(pasteFrom(data)).toBe(true);
    expect(changes).toBe(1);
    expect(Object.keys(store().topics)).toHaveLength(before + 3);
    expect(Object.keys(store().relationships)).toHaveLength(1);
    expect(Object.keys(store().boundaries)).toHaveLength(1);
    for (const t of Object.values(store().topics)) expect(t.boardId).toBe(OTHER);

    expect(history.undo()).toBe('applied');
    expect(Object.keys(store().topics)).toHaveLength(before);
    expect(store().relationships).toEqual({});
    expect(store().boundaries).toEqual({});
  });

  it('tells the user when images of another map were not pasted', () => {
    startMapA();
    store().updateTopics(['a1'], {
      image: { assetId: '11111111-1111-4111-8111-111111111111', width: 120 },
    });
    store().select(['a'], 'a');
    const data = transfer();
    copySelectionTo(data);
    startMapB();
    store().select(['x'], 'x');
    expect(pasteFrom(data)).toBe(true);
    expect(useMindMapHistoryStore.getState().notice).toBe(
      'Images were not copied: they belong to another board.',
    );
    expect(Object.values(store().topics).every((t) => t.image === null)).toBe(true);
  });

  it('shows the duplicate notice only when the duplicate was applied', () => {
    // No central topic: the map cannot be edited, so the floating duplicate is refused.
    const floating = [
      topic('a', BOARD, 'a0', { side: 'RIGHT' }),
      topic('a1', 'a', 'a0'),
      topic('a2', 'a', 'a1'),
      topic('s', 'a', 'a2', { summaryId: 'sum' }),
      topic('f', null, 'a0', { floatingPosition: { x: 0, y: 300 } }),
    ];
    const snap = snapshot(floating, { summaries: [summary('sum', 'a', ['a1', 'a2'], 's')] });
    store().start(SESSION, { ...snap, topics: snap.topics.filter((t) => t.id !== BOARD) }, []);
    store().select(['a1', 'a2', 'f'], 'f');
    expect(duplicateSelection()).toBe(false);
    expect(useMindMapHistoryStore.getState().notice).toBeNull();
  });

  it('cuts as one step: the clipboard gets the branch, the map loses it', () => {
    startMapA();
    store().select(['a'], 'a');
    const data = transfer();
    changes = 0;
    expect(cutSelectionTo(data)).toBe(true);
    expect(changes).toBe(1);
    expect(store().topics.a).toBeUndefined();
    expect(store().topics.a1).toBeUndefined();
    expect(data.getData(MINDMAP_CLIPBOARD_MIME)).toContain('Alpha');

    history.undo();
    expect(store().topics.a1).toBeDefined();
  });

  it('does not cut the central topic', () => {
    startMapA();
    store().select([BOARD], BOARD);
    const data = transfer();
    expect(cutSelectionTo(data)).toBe(false);
    expect(store().topics[BOARD]).toBeDefined();
    expect(data.data.size).toBe(0);
  });

  it('duplicates the selection after the original as one step', () => {
    startMapA();
    store().select(['a1'], 'a1');
    changes = 0;
    expect(duplicateSelection()).toBe(true);
    expect(changes).toBe(1);
    const titles = childrenOf('a')
      .sort((x, y) => (x.orderKey < y.orderKey ? -1 : 1))
      .map((t) => t.title);
    expect(titles).toEqual(['A1', 'A1', 'A2']);
  });

  it('shows the notice and changes nothing when the paste is too large', () => {
    startMapA();
    store().select(['b'], 'b');
    const text = Array.from({ length: 2001 }, (_, i) => `Line ${i}`).join('\n');
    changes = 0;
    expect(pasteFrom(transfer({ 'text/plain': text }))).toBe(true);
    expect(changes).toBe(0);
    expect(useMindMapHistoryStore.getState().notice).toBe(
      'Too many topics to paste (2001). The limit is 2000.',
    );
  });

  it('leaves a paste while editing a title to the browser', () => {
    startMapA();
    store().select(['b'], 'b');
    store().startEditing('b');
    expect(pasteFrom(transfer({ 'text/plain': 'text' }))).toBe(false);
    expect(childrenOf('b')).toEqual([]);
  });

  it('lets read-only users copy, but not cut, paste or duplicate', () => {
    startMapA(false);
    store().select(['a'], 'a');
    const data = transfer();
    expect(copySelectionTo(data)).toBe(true);
    expect(data.getData('text/plain')).toContain('Alpha');

    changes = 0;
    expect(cutSelectionTo(transfer())).toBe(false);
    expect(pasteFrom(data)).toBe(false);
    expect(duplicateSelection()).toBe(false);
    expect(changes).toBe(0);
    expect(store().topics.a).toBeDefined();
  });
  it('pastes under the focus topic when no topic is selected', () => {
    startMapA();
    store().enterFocus('a');
    store().selectStructure({ kind: 'relationships', id: 'r' });
    expect(store().selection).toEqual([]);
    expect(pasteFrom(transfer({ 'text/plain': 'Pasted' }))).toBe(true);
    const pasted = Object.values(store().topics).find((t) => t.title === 'Pasted');
    expect(pasted?.parentId).toBe('a');
  });

  it('does not duplicate the focus topic (its copy would be outside the focus)', () => {
    startMapA();
    store().enterFocus('a');
    store().select(['a'], 'a');
    const before = Object.keys(store().topics).length;
    expect(duplicateSelection()).toBe(false);
    expect(Object.keys(store().topics)).toHaveLength(before);
  });
});
