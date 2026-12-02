import {
  layoutMindMap,
  type MindMapLayoutKind,
  type MindMapLayoutResult,
} from '@board/mindmap-engine';
import { describe, expect, it } from 'vitest';

import { BOARD, topic, treeOf } from '../test-fixtures';
import { findDropTarget } from './drop-target';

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
});
