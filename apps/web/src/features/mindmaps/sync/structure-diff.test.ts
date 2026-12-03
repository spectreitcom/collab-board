import { describe, expect, it } from 'vitest';

import { boundary, relationship, summary, uuid } from '../test-fixtures';
import { diffBoundary, diffRelationship, diffSummary } from './structure-diff';

const A = uuid(1);
const B = uuid(2);
const C = uuid(3);
const R = uuid(100);
const G = uuid(200);
const S = uuid(300);
const T = uuid(301);
const DELETED = '2026-12-02T12:00:00.000Z';

describe('diffRelationship', () => {
  it('adds a new relationship with its whole content', () => {
    const current = relationship(R, A, B, { label: 'Depends on' });
    expect(diffRelationship(undefined, current)).toEqual({
      operation: {
        type: 'ADD_RELATIONSHIP',
        relationshipId: R,
        payload: {
          fromTopicId: A,
          toTopicId: B,
          label: 'Depends on',
          controls: current.controls,
          startArrow: 'NONE',
          endArrow: 'ARROW',
        },
      },
      partial: false,
    });
  });

  it('sends only the changed fields with the confirmed version', () => {
    const base = relationship(R, A, B, { version: 3 });
    expect(diffRelationship(base, { ...base, label: 'x', startArrow: 'ARROW' })).toEqual({
      operation: {
        type: 'UPDATE_RELATIONSHIP',
        relationshipId: R,
        expectedVersion: 3,
        payload: { changes: { label: 'x', startArrow: 'ARROW' } },
      },
      partial: false,
    });
    expect(diffRelationship(base, { ...base, version: 4 })).toBeNull();
  });

  it('deletes a removed relationship and restores a tombstone, with the changes after it', () => {
    const base = relationship(R, A, B, { version: 2 });
    expect(diffRelationship(base, undefined)?.operation).toEqual({
      type: 'DELETE_RELATIONSHIP',
      relationshipId: R,
      expectedVersion: 2,
      payload: {},
    });
    const tombstone = { ...base, version: 3, deletedAt: DELETED };
    expect(diffRelationship(undefined, base, tombstone)).toEqual({
      operation: {
        type: 'RESTORE_RELATIONSHIP',
        relationshipId: R,
        expectedVersion: 3,
        payload: {},
      },
      partial: false,
    });
    expect(diffRelationship(undefined, { ...base, label: 'later' }, tombstone)?.partial).toBe(true);
    expect(diffRelationship(undefined, undefined, tombstone)).toBeNull();
  });
});

describe('diffBoundary', () => {
  it('adds, updates title and members, deletes and restores', () => {
    const current = boundary(G, A, [B, C], { title: 'Scope' });
    expect(diffBoundary(undefined, current)?.operation).toEqual({
      type: 'ADD_BOUNDARY',
      boundaryId: G,
      payload: { parentTopicId: A, memberIds: [B, C], title: 'Scope' },
    });
    expect(diffBoundary(current, { ...current, memberIds: [C] })?.operation).toEqual({
      type: 'UPDATE_BOUNDARY',
      boundaryId: G,
      expectedVersion: 1,
      payload: { changes: { memberIds: [C] } },
    });
    expect(diffBoundary(current, undefined)?.operation.type).toBe('DELETE_BOUNDARY');
    expect(
      diffBoundary(undefined, current, { ...current, version: 2, deletedAt: DELETED })?.operation,
    ).toEqual({ type: 'RESTORE_BOUNDARY', boundaryId: G, expectedVersion: 2, payload: {} });
  });
});

describe('diffSummary', () => {
  it('adds a summary with its summary topic title', () => {
    expect(diffSummary(undefined, summary(S, A, [B, C], T), undefined, 'Total')).toEqual({
      operation: {
        type: 'ADD_SUMMARY',
        summaryId: S,
        payload: { parentTopicId: A, memberIds: [B, C], topicId: T, title: 'Total' },
      },
      partial: false,
    });
  });

  it('updates members, deletes and restores', () => {
    const base = summary(S, A, [B, C], T);
    expect(diffSummary(base, { ...base, memberIds: [B] })?.operation).toEqual({
      type: 'UPDATE_SUMMARY',
      summaryId: S,
      expectedVersion: 1,
      payload: { changes: { memberIds: [B] } },
    });
    expect(diffSummary(base, undefined)?.operation.type).toBe('DELETE_SUMMARY');
    expect(
      diffSummary(undefined, base, { ...base, version: 2, deletedAt: DELETED })?.operation.type,
    ).toBe('RESTORE_SUMMARY');
  });
});
