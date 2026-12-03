import { MAX_RELATIONSHIPS_PER_MAP } from '@board/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MindMapHistory, storeHistoryTarget } from '../history/mindmap-history';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { BOARD, boundary, relationship, SESSION, snapshot, topic } from '../test-fixtures';
import { deleteTopics, moveTopicTo } from './mindmap-commands';
import {
  addBoundaryToSelection,
  addFloatingTopic,
  addRelationshipTo,
  addSummaryToSelection,
  cancelEditingStructure,
  cancelRelationship,
  commitStructureText,
  deleteSelectedStructure,
  detachTopic,
  moveFloatingTopic,
  setRelationshipControls,
  startEditingStructure,
  startRelationship,
} from './structure-commands';
import { computeMapLayout } from './use-layout';

const store = () => useMindMapStore.getState();
const tool = () => useStructureToolStore.getState();
const CONTROLS = [
  { dx: 10, dy: -20 },
  { dx: -10, dy: -20 },
] as const;

let history: MindMapHistory;
let changes: number;
let unsubscribe: () => void;

// Central → a (RIGHT: a1, a2, a3), b (LEFT); floating f → f1; boundary g over a1..a2; relationship r a1 → b.
function start(canEdit = true) {
  store().start(
    { ...SESSION, canEdit },
    snapshot(
      [
        topic('a', BOARD, 'a0', { side: 'RIGHT' }),
        topic('a1', 'a', 'a0'),
        topic('a2', 'a', 'a1'),
        topic('a3', 'a', 'a2'),
        topic('b', BOARD, 'a1', { side: 'LEFT' }),
        topic('f', null, 'a0', { floatingPosition: { x: 0, y: 300 } }),
        topic('f1', 'f', 'a0'),
      ],
      {
        boundaries: [boundary('g', 'a', ['a1', 'a2'])],
        relationships: [relationship('r', 'a1', 'b')],
      },
    ),
    [],
  );
  history = new MindMapHistory(storeHistoryTarget());
  changes = 0;
  unsubscribe = subscribeMindMapChanges(
    ({ ids, previous, settingsPrevious, selectionPrevious, structure }) => {
      changes++;
      history.record(ids, previous, { settingsPrevious, selectionPrevious, structure });
    },
  );
}

beforeEach(() => start());
afterEach(() => {
  unsubscribe();
  cancelRelationship();
  cancelEditingStructure();
});

describe('relationship tool', () => {
  it('starts from the primary topic, creates the relationship on the next topic and selects it', () => {
    store().select(['a2'], 'a2');
    expect(startRelationship()).toBe(true);
    expect(tool().relationshipFrom).toBe('a2');

    expect(addRelationshipTo('b', CONTROLS)).toBe(true);
    expect(tool().relationshipFrom).toBeNull();
    const created = Object.values(store().relationships).find((r) => r.fromTopicId === 'a2')!;
    expect(created).toMatchObject({ toTopicId: 'b', controls: CONTROLS, label: '' });
    expect(store().structureSelection).toEqual({ kind: 'relationships', id: created.id });
    expect(changes).toBe(1);

    expect(history.undo()).toBe('applied');
    expect(store().relationships[created.id]).toBeUndefined();
  });

  it('a click on the start topic itself only ends the tool', () => {
    store().select(['a2'], 'a2');
    startRelationship();
    expect(addRelationshipTo('a2', CONTROLS)).toBe(false);
    expect(tool().relationshipFrom).toBeNull();
    expect(changes).toBe(0);
  });

  it('is cancelled without a change', () => {
    store().select(['a2'], 'a2');
    startRelationship();
    cancelRelationship();
    expect(tool().relationshipFrom).toBeNull();
    expect(addRelationshipTo('b', CONTROLS)).toBe(false);
    expect(changes).toBe(0);
  });

  it('refuses at the relationship limit of the map', () => {
    const many = Object.fromEntries(
      Array.from({ length: MAX_RELATIONSHIPS_PER_MAP }, (_, i) => [
        `r${i}`,
        relationship(`r${i}`, 'a1', 'b'),
      ]),
    );
    useMindMapStore.setState({ relationships: many });
    store().select(['a2'], 'a2');
    expect(startRelationship()).toBe(false);
  });

  it('changes the control points as one step', () => {
    setRelationshipControls('r', [
      { dx: 1, dy: 2 },
      { dx: 3, dy: 4 },
    ]);
    expect(store().relationships.r?.controls).toEqual([
      { dx: 1, dy: 2 },
      { dx: 3, dy: 4 },
    ]);
    history.undo();
    expect(store().relationships.r?.controls).toEqual(relationship('r', 'a1', 'b').controls);
  });
});

describe('boundaries and summaries', () => {
  it('adds a boundary around the selected siblings', () => {
    store().select(['a3', 'a2'], 'a2');
    expect(addBoundaryToSelection()).toBe(true);
    const added = Object.values(store().boundaries).find((b) => b.id !== 'g')!;
    expect(added).toMatchObject({ parentTopicId: 'a', memberIds: ['a2', 'a3'], title: '' });
  });

  it('refuses a boundary across both sides of the central topic in the map layout', () => {
    store().select(['a', 'b'], 'b');
    expect(addBoundaryToSelection()).toBe(false);
    expect(changes).toBe(0);
  });

  it('adds a summary with its summary topic and starts editing that topic', () => {
    store().select(['a1', 'a2'], 'a2');
    expect(addSummaryToSelection()).toBe(true);
    const summary = Object.values(store().summaries)[0]!;
    expect(summary).toMatchObject({ parentTopicId: 'a', memberIds: ['a1', 'a2'] });
    expect(store().topics[summary.topicId]).toMatchObject({ parentId: 'a', summaryId: summary.id });
    expect(store().editing).toEqual({ id: summary.topicId });
  });

  it('edits a boundary title and a relationship label, one step each', () => {
    startEditingStructure({ kind: 'boundaries', id: 'g' });
    expect(tool().editing).toEqual({ kind: 'boundaries', id: 'g' });
    commitStructureText({ kind: 'boundaries', id: 'g' }, 'Group');
    expect(tool().editing).toBeNull();
    expect(store().boundaries.g?.title).toBe('Group');

    startEditingStructure({ kind: 'relationships', id: 'r' });
    commitStructureText({ kind: 'relationships', id: 'r' }, 'depends on');
    expect(store().relationships.r?.label).toBe('depends on');
    expect(changes).toBe(2);
  });

  it('deletes the selected relationship or boundary', () => {
    store().selectStructure({ kind: 'relationships', id: 'r' });
    expect(deleteSelectedStructure()).toBe(true);
    expect(store().relationships.r).toBeUndefined();
    expect(store().structureSelection).toBeNull();

    store().selectStructure({ kind: 'boundaries', id: 'g' });
    expect(deleteSelectedStructure()).toBe(true);
    expect(store().boundaries.g).toBeUndefined();

    history.undo();
    expect(store().boundaries.g).toBeDefined();
    expect(deleteSelectedStructure()).toBe(false);
  });
});

describe('floating topics', () => {
  it('adds a floating topic at a position and starts editing it', () => {
    expect(addFloatingTopic({ x: 120, y: -80 })).toBe(true);
    const id = store().editing!.id;
    expect(store().topics[id]).toMatchObject({
      parentId: null,
      floatingPosition: { x: 120, y: -80 },
      title: '',
    });
    expect(store().selection).toEqual([id]);
    history.undo();
    expect(store().topics[id]).toBeUndefined();
  });

  it('detaches an attached topic and moves a floating one', () => {
    expect(detachTopic('a3', { x: 400, y: 50 })).toBe(true);
    expect(store().topics.a3).toMatchObject({
      parentId: null,
      floatingPosition: { x: 400, y: 50 },
    });
    expect(moveFloatingTopic('f', { x: -5, y: 6 })).toBe(true);
    expect(store().topics.f?.floatingPosition).toEqual({ x: -5, y: 6 });
    expect(moveFloatingTopic('a1', { x: 0, y: 0 })).toBe(false);
  });
});

describe('read-only maps', () => {
  it('change nothing', () => {
    unsubscribe();
    start(false);
    store().select(['a1', 'a2'], 'a2');
    expect(startRelationship()).toBe(false);
    expect(addBoundaryToSelection()).toBe(false);
    expect(addSummaryToSelection()).toBe(false);
    expect(addFloatingTopic({ x: 0, y: 0 })).toBe(false);
    expect(detachTopic('a3', { x: 0, y: 0 })).toBe(false);
    expect(moveFloatingTopic('f', { x: 0, y: 0 })).toBe(false);
    setRelationshipControls('r', [
      { dx: 1, dy: 1 },
      { dx: 1, dy: 1 },
    ]);
    startEditingStructure({ kind: 'boundaries', id: 'g' });
    expect(tool().editing).toBeNull();
    commitStructureText({ kind: 'boundaries', id: 'g' }, 'Mine');
    store().selectStructure({ kind: 'relationships', id: 'r' });
    expect(deleteSelectedStructure()).toBe(false);
    expect(changes).toBe(0);
  });
});

describe('client history (plan Review Focus)', () => {
  const boundaryWidth = () => {
    const { topics, relationships, boundaries, summaries } = store();
    const map = computeMapLayout(topics, BOARD, new Set(), undefined, undefined, {
      relationships,
      boundaries,
      summaries,
    })!;
    return map.layout.boundaries.find((g) => g.id === 'g')?.rect.width;
  };

  it('1: undo of a drag out of a boundary brings back the member and the boundary width', () => {
    const width = boundaryWidth();
    expect(width).toBeGreaterThan(0);
    // a2 to the other side: the boundary keeps a1 only.
    expect(moveTopicTo('a2', { parentId: 'b', index: 0 })).toBe(true);
    expect(store().boundaries.g?.memberIds).toEqual(['a1']);

    expect(history.undo()).toBe('applied');
    expect(store().topics.a2?.parentId).toBe('a');
    expect(store().boundaries.g?.memberIds).toEqual(['a1', 'a2']);
    expect(boundaryWidth()).toBe(width);
  });

  it('2: undo of a topic delete brings back its relationships', () => {
    expect(deleteTopics(['a1'])).toBe(true);
    expect(store().relationships.r).toBeUndefined();
    expect(history.undo()).toBe('applied');
    expect(store().topics.a1).toBeDefined();
    expect(store().relationships.r).toMatchObject({ fromTopicId: 'a1', toTopicId: 'b' });
  });

  it('4: dragging the root, or a floating topic onto its own descendant, changes and sends nothing', () => {
    expect(moveTopicTo(BOARD, { parentId: 'a', index: 0 })).toBe(false);
    expect(moveTopicTo('f', { parentId: 'f1', index: 0 })).toBe(false);
    expect(detachTopic(BOARD, { x: 0, y: 0 })).toBe(false);
    expect(changes).toBe(0);
    expect(store().topics.f?.parentId).toBeNull();
  });
});
