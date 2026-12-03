import { type MindMapTopic, MindMapOperationSchema } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { BOARD, topic } from '../test-fixtures';
import { diffTopic } from './topic-diff';

const ID = '3f1e2d4c-5b6a-4789-8a0b-1c2d3e4f5a6b';
const OTHER = '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d';
const base: MindMapTopic = topic(ID, BOARD, 'a0', { side: 'RIGHT', title: 'Idea', version: 3 });

function diff(
  b: MindMapTopic | undefined,
  current: MindMapTopic | undefined,
  tombstone?: MindMapTopic,
) {
  const result = diffTopic(b, current, tombstone);
  if (result) expect(MindMapOperationSchema.safeParse(result.operation).success).toBe(true);
  return result;
}

describe('diffTopic', () => {
  it('returns null without a difference', () => {
    expect(diff(base, { ...base, version: 3, updatedAt: '2026-12-03T00:00:00.000Z' })).toBeNull();
    expect(diff(undefined, undefined)).toBeNull();
  });

  it('adds a new topic with its position and title', () => {
    expect(diff(undefined, base)).toEqual({
      operation: {
        type: 'ADD_TOPIC',
        topicId: ID,
        payload: { parentId: BOARD, orderKey: 'a0', side: 'RIGHT', title: 'Idea' },
      },
      partial: false,
    });
  });

  it('deletes a removed topic with the confirmed version', () => {
    expect(diff(base, undefined)?.operation).toEqual({
      type: 'DELETE_TOPIC',
      topicId: ID,
      expectedVersion: 3,
      payload: {},
    });
  });

  it('renames with UPDATE_TOPIC', () => {
    expect(diff(base, { ...base, title: 'Better' })).toEqual({
      operation: {
        type: 'UPDATE_TOPIC',
        topicId: ID,
        expectedVersion: 3,
        payload: { changes: { title: 'Better' } },
      },
      partial: false,
    });
  });

  it('moves with MOVE_TOPIC when the parent, order key or side changed; a rename follows', () => {
    expect(diff(base, { ...base, orderKey: 'a1' })?.operation).toEqual({
      type: 'MOVE_TOPIC',
      topicId: ID,
      expectedVersion: 3,
      payload: { parentId: BOARD, orderKey: 'a1', side: 'RIGHT', floatingPosition: null },
    });
    expect(diff(base, { ...base, side: 'LEFT' })?.operation.type).toBe('MOVE_TOPIC');
    const both = diff(base, { ...base, parentId: OTHER, side: null, title: 'Moved' });
    expect(both).toEqual({
      operation: {
        type: 'MOVE_TOPIC',
        topicId: ID,
        expectedVersion: 3,
        payload: { parentId: OTHER, orderKey: 'a0', side: null, floatingPosition: null },
      },
      partial: true,
    });
  });

  it('restores a topic deleted on the server; further differences follow', () => {
    const tombstone = { ...base, version: 4, deletedAt: '2026-12-02T11:00:00.000Z' };
    expect(diff(undefined, { ...base, deletedAt: null }, tombstone)).toEqual({
      operation: { type: 'RESTORE_TOPIC', topicId: ID, expectedVersion: 4, payload: {} },
      partial: false,
    });
    expect(diff(undefined, { ...base, title: 'Changed' }, tombstone)?.partial).toBe(true);
    expect(diff(undefined, undefined, tombstone)).toBeNull();
  });
  it('sends only the changed style with UPDATE_TOPIC', () => {
    expect(diff(base, { ...base, style: { fill: '#ff0000', bold: true } })).toEqual({
      operation: {
        type: 'UPDATE_TOPIC',
        topicId: ID,
        expectedVersion: 3,
        payload: { changes: { style: { fill: '#ff0000', bold: true } } },
      },
      partial: false,
    });
  });

  it('sends every changed content field in one UPDATE_TOPIC, a new image asset in its own', () => {
    const current: MindMapTopic = {
      ...base,
      title: 'New',
      note: '**note**',
      markers: ['priority-1'],
      labels: ['urgent'],
      hyperlink: 'https://example.com/',
      image: { assetId: OTHER, width: 120 },
    };
    expect(diff(base, current)).toEqual({
      operation: {
        type: 'UPDATE_TOPIC',
        topicId: ID,
        expectedVersion: 3,
        payload: {
          changes: {
            title: 'New',
            note: '**note**',
            markers: ['priority-1'],
            labels: ['urgent'],
            hyperlink: 'https://example.com/',
          },
        },
      },
      partial: true,
    });
    // Ruling P9: the server may refuse the asset; on its own, the refusal costs only the image.
    const { image: _image, ...contentOnly } = current;
    expect(diff({ ...contentOnly, image: null, version: 4 }, current)).toEqual({
      operation: {
        type: 'UPDATE_TOPIC',
        topicId: ID,
        expectedVersion: 4,
        payload: { changes: { image: { assetId: OTHER, width: 120 } } },
      },
      partial: false,
    });
    // Resizing the same asset needs no asset check: it goes with the other changes.
    expect(
      diff(current, { ...current, note: 'other', image: { assetId: OTHER, width: 200 } })
        ?.operation,
    ).toMatchObject({
      payload: { changes: { note: 'other', image: { assetId: OTHER, width: 200 } } },
    });
    // Clearing goes out as null / empty values.
    expect(
      diff(current, { ...current, hyperlink: null, image: null, labels: [] })?.operation,
    ).toMatchObject({
      payload: { changes: { hyperlink: null, image: null, labels: [] } },
    });
  });

  it('ignores key order and null versus missing style keys, but not array order', () => {
    const styled = { ...base, style: { fill: '#ff0000', bold: true } };
    expect(diff(styled, { ...base, style: { bold: true, fill: '#ff0000' } })).toBeNull();
    expect(diff(base, { ...base, style: { fill: null } })).toBeNull();
    expect(
      diff(
        { ...base, image: { assetId: OTHER, width: 40 } },
        { ...base, image: { width: 40, assetId: OTHER } },
      ),
    ).toBeNull();
    const labelled = { ...base, labels: ['a', 'b'] };
    expect(diff(labelled, { ...base, labels: ['b', 'a'] })?.operation).toMatchObject({
      payload: { changes: { labels: ['b', 'a'] } },
    });
  });

  it('adds a new topic with content and sends the content next', () => {
    const result = diff(undefined, { ...base, markers: ['flag-red'] });
    expect(result?.operation.type).toBe('ADD_TOPIC');
    expect(result?.partial).toBe(true);
  });

  it('follows a move with the content changes', () => {
    const result = diff(base, { ...base, orderKey: 'a1', note: 'moved' });
    expect(result?.operation.type).toBe('MOVE_TOPIC');
    expect(result?.partial).toBe(true);
  });

  it('detaches, repositions and attaches a floating topic with MOVE_TOPIC', () => {
    const floating = { ...base, parentId: null, side: null, floatingPosition: { x: 5, y: 6 } };
    expect(diff(base, floating)?.operation).toMatchObject({
      type: 'MOVE_TOPIC',
      payload: { parentId: null, side: null, floatingPosition: { x: 5, y: 6 } },
    });
    expect(
      diff(floating, { ...floating, floatingPosition: { x: 7, y: 6 } })?.operation,
    ).toMatchObject({ type: 'MOVE_TOPIC', payload: { floatingPosition: { x: 7, y: 6 } } });
    expect(diff(floating, base)?.operation).toMatchObject({
      type: 'MOVE_TOPIC',
      payload: { parentId: BOARD, floatingPosition: null },
    });
  });

  it('adds a new floating topic under the root and detaches it in the same batch', () => {
    const floating = { ...base, parentId: null, side: null, floatingPosition: { x: 5, y: 6 } };
    const added = diff(undefined, floating);
    expect(added).toEqual({
      operation: {
        type: 'ADD_TOPIC',
        topicId: ID,
        payload: { parentId: BOARD, orderKey: 'a0', side: 'RIGHT', title: 'Idea' },
      },
      // Right after the add (expected version 1: the version ADD_TOPIC creates).
      then: {
        type: 'MOVE_TOPIC',
        topicId: ID,
        expectedVersion: 1,
        payload: { parentId: null, orderKey: 'a0', side: null, floatingPosition: { x: 5, y: 6 } },
      },
      partial: false,
    });
    expect(MindMapOperationSchema.safeParse(added?.then).success).toBe(true);
    // Content beyond the title still follows in the next batch.
    expect(diff(undefined, { ...floating, note: 'later' })?.partial).toBe(true);
  });
});
