import { describe, expect, it } from 'vitest';

import {
  MAX_MINDMAP_OPERATIONS_PER_BATCH,
  MindMapLayoutSchema,
  MindMapOperationRequestSchema,
  MindMapOperationSchema,
  MindMapTopicSchema,
  TOPIC_TITLE_MAX_LENGTH,
} from '../index.js';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const addTopic = (title: string) => ({
  type: 'ADD_TOPIC',
  topicId: id(1),
  payload: { parentId: id(9), orderKey: 'a0', side: null, title },
});

const request = (operations: unknown[]) => ({
  operationId: id(2),
  boardId: id(9),
  clientId: 'client-1',
  baseRevision: '0',
  operations,
});

describe('mind map contracts', () => {
  it('rejects a too long topic title', () => {
    expect(
      MindMapOperationSchema.safeParse(addTopic('x'.repeat(TOPIC_TITLE_MAX_LENGTH + 1))).success,
    ).toBe(false);
    expect(MindMapOperationSchema.safeParse(addTopic('')).success).toBe(true);
  });

  it('rejects UPDATE_TOPIC with empty changes', () => {
    const op = {
      type: 'UPDATE_TOPIC',
      topicId: id(1),
      expectedVersion: 1,
      payload: { changes: {} },
    };
    expect(MindMapOperationSchema.safeParse(op).success).toBe(false);
  });

  it('rejects unknown payload keys', () => {
    const op = addTopic('a');
    expect(
      MindMapOperationSchema.safeParse({ ...op, payload: { ...op.payload, extra: 1 } }).success,
    ).toBe(false);
  });

  it('rejects a batch over the limit', () => {
    const ops = Array.from({ length: MAX_MINDMAP_OPERATIONS_PER_BATCH + 1 }, () => addTopic('a'));
    expect(MindMapOperationRequestSchema.safeParse(request(ops)).success).toBe(false);
  });

  it('parses a batch mixing all operation types', () => {
    const existing = { topicId: id(1), expectedVersion: 1 };
    const ops = [
      addTopic('a'),
      { type: 'UPDATE_TOPIC', ...existing, payload: { changes: { title: 'b' } } },
      {
        type: 'MOVE_TOPIC',
        ...existing,
        payload: { parentId: id(9), orderKey: 'a1', side: 'LEFT' },
      },
      { type: 'DELETE_TOPIC', ...existing, payload: {} },
      { type: 'RESTORE_TOPIC', ...existing, payload: {} },
      {
        type: 'UPDATE_MAP',
        expectedVersion: 1,
        payload: { changes: { layout: 'LOGIC_RIGHT' } },
      },
    ];
    expect(MindMapOperationRequestSchema.safeParse(request(ops)).success).toBe(true);
  });

  it('parses a topic snapshot', () => {
    const topic = {
      id: id(1),
      boardId: id(9),
      parentId: null,
      orderKey: 'a0',
      side: null,
      title: '',
      version: 1,
      createdBy: id(3),
      updatedBy: id(3),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
    };
    expect(MindMapTopicSchema.safeParse(topic).success).toBe(true);
  });

  it('does not know post-MM1 layouts', () => {
    expect(() => MindMapLayoutSchema.parse('TREE')).toThrow();
  });
});
