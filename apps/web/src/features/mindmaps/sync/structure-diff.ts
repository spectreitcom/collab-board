import type {
  MindMapBoundary,
  MindMapOperation,
  MindMapRelationship,
  MindMapSummary,
} from '@board/contracts';

import { sameValue } from '../model/topic-content';
import type { TopicDiff } from './topic-diff';

/*
 * Relationship, boundary and summary counterparts of `diffTopic`: the difference between the last server-confirmed
 * state (`base`) and the editor state (`current`) becomes one operation with the confirmed version as
 * `expectedVersion`. A `tombstone` (the last server state of a deleted object) is restored rather than added again;
 * differences from the restored state follow in the next batch (`partial`).
 */

const RELATIONSHIP_FIELDS = ['label', 'controls', 'startArrow', 'endArrow'] as const;

type RelationshipChanges = Partial<Pick<MindMapRelationship, (typeof RELATIONSHIP_FIELDS)[number]>>;

function relationshipChanges(
  base: MindMapRelationship,
  current: MindMapRelationship,
): RelationshipChanges {
  const changes: Record<string, unknown> = {};
  for (const field of RELATIONSHIP_FIELDS)
    if (!sameValue(base[field], current[field])) changes[field] = current[field];
  return changes;
}

const sameMembers = (a: readonly string[], b: readonly string[]) => sameValue(a, b);

export function diffRelationship(
  base: MindMapRelationship | undefined,
  current: MindMapRelationship | undefined,
  tombstone?: MindMapRelationship,
): TopicDiff | null {
  if (!base && !current) return null;
  if (!base && tombstone) {
    const restored = { ...tombstone, deletedAt: null };
    return {
      operation: {
        type: 'RESTORE_RELATIONSHIP',
        relationshipId: tombstone.id,
        expectedVersion: tombstone.version,
        payload: {},
      },
      partial: diffRelationship(restored, current) !== null,
    };
  }
  if (!base) {
    const { id, fromTopicId, toTopicId, label, controls, startArrow, endArrow } = current!;
    return {
      operation: {
        type: 'ADD_RELATIONSHIP',
        relationshipId: id,
        payload: { fromTopicId, toTopicId, label, controls, startArrow, endArrow },
      },
      partial: false,
    };
  }
  const relationshipId = base.id;
  const expectedVersion = base.version;
  if (!current) {
    return {
      operation: { type: 'DELETE_RELATIONSHIP', relationshipId, expectedVersion, payload: {} },
      partial: false,
    };
  }
  const changes = relationshipChanges(base, current);
  if (Object.keys(changes).length === 0) return null;
  return {
    operation: {
      type: 'UPDATE_RELATIONSHIP',
      relationshipId,
      expectedVersion,
      payload: { changes },
    },
    partial: false,
  };
}

export function diffBoundary(
  base: MindMapBoundary | undefined,
  current: MindMapBoundary | undefined,
  tombstone?: MindMapBoundary,
): TopicDiff | null {
  if (!base && !current) return null;
  if (!base && tombstone) {
    return {
      operation: {
        type: 'RESTORE_BOUNDARY',
        boundaryId: tombstone.id,
        expectedVersion: tombstone.version,
        payload: {},
      },
      partial: diffBoundary({ ...tombstone, deletedAt: null }, current) !== null,
    };
  }
  if (!base) {
    const { id, parentTopicId, memberIds, title } = current!;
    return {
      operation: {
        type: 'ADD_BOUNDARY',
        boundaryId: id,
        payload: { parentTopicId, memberIds, title },
      },
      partial: false,
    };
  }
  const boundaryId = base.id;
  const expectedVersion = base.version;
  if (!current) {
    return {
      operation: { type: 'DELETE_BOUNDARY', boundaryId, expectedVersion, payload: {} },
      partial: false,
    };
  }
  const changes: { title?: string; memberIds?: string[] } = {};
  if (base.title !== current.title) changes.title = current.title;
  if (!sameMembers(base.memberIds, current.memberIds)) changes.memberIds = current.memberIds;
  if (Object.keys(changes).length === 0) return null;
  return {
    operation: { type: 'UPDATE_BOUNDARY', boundaryId, expectedVersion, payload: { changes } },
    partial: false,
  };
}

/** `title` is the summary topic's title, sent with `ADD_SUMMARY` (which creates the summary topic). */
export function diffSummary(
  base: MindMapSummary | undefined,
  current: MindMapSummary | undefined,
  tombstone?: MindMapSummary,
  title = '',
): TopicDiff | null {
  if (!base && !current) return null;
  if (!base && tombstone) {
    return {
      operation: {
        type: 'RESTORE_SUMMARY',
        summaryId: tombstone.id,
        expectedVersion: tombstone.version,
        payload: {},
      },
      partial: diffSummary({ ...tombstone, deletedAt: null }, current) !== null,
    };
  }
  if (!base) {
    const { id, parentTopicId, memberIds, topicId } = current!;
    const operation: MindMapOperation = {
      type: 'ADD_SUMMARY',
      summaryId: id,
      payload: { parentTopicId, memberIds, topicId, title },
    };
    return { operation, partial: false };
  }
  const summaryId = base.id;
  const expectedVersion = base.version;
  if (!current) {
    return {
      operation: { type: 'DELETE_SUMMARY', summaryId, expectedVersion, payload: {} },
      partial: false,
    };
  }
  if (sameMembers(base.memberIds, current.memberIds)) return null;
  return {
    operation: {
      type: 'UPDATE_SUMMARY',
      summaryId,
      expectedVersion,
      payload: { changes: { memberIds: current.memberIds } },
    },
    partial: false,
  };
}
