import {
  layoutMindMap,
  type MindMapLayoutKind,
  type MindMapLayoutResult,
  type MindMapTree,
} from '@board/mindmap-engine';
import { describe, expect, it } from 'vitest';

import { BOARD, summary, topic, treeOf } from '../test-fixtures';
import { DETACH_DISTANCE, findDropTarget, findFreeDrop } from './drop-target';

// root ─┬ a ── a1
//       └ b
const topics = Object.fromEntries(
  [
    topic(BOARD, null),
    topic('a', BOARD, 'a0', { side: 'RIGHT' }),
    topic('a1', 'a', 'a0'),
    topic('b', BOARD, 'a1', { side: 'RIGHT' }),
  ].map((t) => [t.id, t]),
);
const tree = treeOf(topics);
const layout = layoutMindMap(tree, 'LOGIC_RIGHT');
const drop = (
  result: MindMapLayoutResult,
  kind: MindMapLayoutKind,
  dragged: string,
  point: { x: number; y: number },
  maxDistance: number,
) => findDropTarget({ tree, layout: result, kind, dragged, point, maxDistance });
const box = (id: string) => layout.boxes.get(id)!;
const centre = (id: string) => ({
  x: box(id).x + box(id).width / 2,
  y: box(id).y + box(id).height / 2,
});

describe('findDropTarget', () => {
  it('drops onto the middle of a topic as its last child', () => {
    const target = drop(layout, 'LOGIC_RIGHT', 'b', centre('a'), 40);
    expect(target?.target).toEqual({ parentId: 'a', index: 1 });
    expect(target?.indicator).toEqual({ kind: 'child', rect: box('a') });
  });

  it('drops before or after a sibling by the pointer position', () => {
    const before = drop(layout, 'LOGIC_RIGHT', 'b', { x: centre('a').x, y: box('a').y + 1 }, 40);
    expect(before?.target).toEqual({ parentId: BOARD, index: 0 });
    expect(before?.indicator.kind).toBe('line');

    const a1 = box('a1');
    const after = drop(layout, 'LOGIC_RIGHT', 'b', { x: centre('a1').x, y: a1.y + a1.height }, 40);
    expect(after?.target).toEqual({ parentId: 'a', index: 1 });
  });

  it('never drops into the dragged subtree', () => {
    const target = drop(layout, 'LOGIC_RIGHT', 'a', centre('a1'), 400);
    expect(target?.target.parentId).not.toBe('a');
    expect(target?.target.parentId).not.toBe('a1');
  });

  it('drops onto the central topic as a child, never beside it', () => {
    const target = drop(layout, 'LOGIC_RIGHT', 'a1', { x: centre(BOARD).x, y: box(BOARD).y }, 40);
    expect(target?.target).toEqual({ parentId: BOARD, index: 2 });
  });

  it('picks the side of the central topic the pointer is on in the map layout', () => {
    const map = layoutMindMap(tree, 'MAP');
    const root = map.boxes.get(BOARD)!;
    const target = drop(map, 'MAP', 'a1', { x: root.x + 2, y: root.y + root.height / 2 }, 40);
    expect(target?.target).toEqual({ parentId: BOARD, index: 2, side: 'LEFT' });
  });

  it('returns null when no topic is near', () => {
    expect(drop(layout, 'LOGIC_RIGHT', 'b', { x: 5_000, y: 5_000 }, 40)).toBeNull();
  });

  it('has no target while the pointer is over the dragged subtree (a drop onto its own descendant snaps back)', () => {
    expect(drop(layout, 'LOGIC_RIGHT', 'a', centre('a1'), 400)).toBeNull();
    expect(drop(layout, 'LOGIC_RIGHT', 'a', centre('a'), 400)).toBeNull();
  });

  it('drops onto a summary topic only as its child', () => {
    const summaryTopics = {
      ...topics,
      s: topic('s', 'a', 'a0', { summaryId: 'sum' }),
    };
    const structured = treeOf(summaryTopics, {
      summaries: { sum: summary('sum', 'a', ['a1'], 's') },
    });
    const result = layoutMindMap(structured, 'LOGIC_RIGHT');
    const s = result.boxes.get('s')!;
    const target = findDropTarget({
      tree: structured,
      layout: result,
      kind: 'LOGIC_RIGHT',
      dragged: 'b',
      point: { x: s.x + s.width / 2, y: s.y + 1 },
      maxDistance: 40,
    });
    expect(target?.target).toEqual({ parentId: 's', index: 0 });
  });
});

describe('findFreeDrop', () => {
  const rootCentre = centre(BOARD);
  const free = (
    dragged: string,
    point: { x: number; y: number },
    on: { tree: MindMapTree; layout: MindMapLayoutResult } = { tree, layout },
  ) =>
    findFreeDrop({
      ...on,
      dragged,
      point,
      centre: { x: point.x + 10, y: point.y + 5 },
      minDistance: DETACH_DISTANCE,
    });

  it('detaches an attached topic dropped more than 80 px from every box, centred where it was dropped', () => {
    const far = { x: layout.bounds.x + layout.bounds.width + 81, y: rootCentre.y };
    expect(free('b', far)).toEqual({
      kind: 'detach',
      position: { x: far.x + 10 - rootCentre.x, y: far.y + 5 - rootCentre.y },
    });
  });

  it('does nothing within 80 px of any box, its own subtree included', () => {
    const right = layout.bounds.x + layout.bounds.width;
    expect(free('b', { x: right + 79, y: rootCentre.y })).toBeNull();
    expect(free('a', centre('a1'))).toBeNull();
  });

  it('never detaches the central topic or a summary topic', () => {
    const far = { x: 10_000, y: 10_000 };
    expect(free(BOARD, far)).toBeNull();
    const structured = treeOf(
      { ...topics, s: topic('s', 'a', 'a0', { summaryId: 'sum' }) },
      { summaries: { sum: summary('sum', 'a', ['a1'], 's') } },
    );
    expect(
      free('s', far, { tree: structured, layout: layoutMindMap(structured, 'LOGIC_RIGHT') }),
    ).toBeNull();
  });

  it('moves a floating topic dropped on empty space', () => {
    const withFloating = treeOf({
      ...topics,
      f: topic('f', null, 'a0', { floatingPosition: { x: 0, y: 400 } }),
    });
    const result = layoutMindMap(withFloating, 'LOGIC_RIGHT');
    const root = result.boxes.get(BOARD)!;
    const far = { x: 10_000, y: 10_000 };
    expect(free('f', far, { tree: withFloating, layout: result })).toEqual({
      kind: 'move',
      position: {
        x: far.x + 10 - (root.x + root.width / 2),
        y: far.y + 5 - (root.y + root.height / 2),
      },
    });
  });

  it('nudges a floating topic: its own subtree does not count, other boxes still do', () => {
    const withFloating = treeOf({
      ...topics,
      f: topic('f', null, 'a0', { floatingPosition: { x: 0, y: 400 } }),
      f1: topic('f1', 'f', 'a0'),
    });
    const result = layoutMindMap(withFloating, 'LOGIC_RIGHT');
    const on = { tree: withFloating, layout: result };
    const own = result.boxes.get('f')!;
    const nudged = { x: own.x + own.width / 2 + 10, y: own.y + own.height / 2 + 10 };
    expect(free('f', nudged, on)).toMatchObject({ kind: 'move' });
    const child = result.boxes.get('f1')!;
    expect(free('f', { x: child.x + 1, y: child.y + 1 }, on)).toMatchObject({ kind: 'move' });
    // Near another topic it is not a free drop.
    const b = result.boxes.get('b')!;
    expect(free('f', { x: b.x + b.width + 10, y: b.y }, on)).toBeNull();
  });
});
