import type { MindMapConflict, MindMapOperation, MindMapSettings } from '@board/contracts';

import {
  MindMapVersionConflictException,
  Relationship,
  RelationshipVersionConflictException,
  RangeVersionConflictException,
  Topic,
  TopicRange,
  TopicVersionConflictException,
} from '../domain';
import { type BatchState, type ConflictTarget, MissingTargetSignal } from './batch-state';
import {
  MindMapConflictException,
  toBoundaryView,
  toRelationshipView,
  toSummaryView,
  toTopicView,
} from './views';

/** Errors that reject a batch as a version conflict (with the authoritative states). */
export type BatchConflictError =
  | TopicVersionConflictException
  | MindMapVersionConflictException
  | RelationshipVersionConflictException
  | RangeVersionConflictException
  | MissingTargetSignal;

export function isBatchConflictError(error: unknown): error is BatchConflictError {
  return (
    error instanceof TopicVersionConflictException ||
    error instanceof MindMapVersionConflictException ||
    error instanceof RelationshipVersionConflictException ||
    error instanceof RangeVersionConflictException ||
    error instanceof MissingTargetSignal
  );
}

/**
 * Authoritative states for the failing target and every other target of the batch whose expected version no longer
 * matches, is missing or deleted (`current: null` for a missing target, or one of the other range kind).
 */
export function batchConflict(
  state: BatchState,
  operations: readonly MindMapOperation[],
  storedSettings: MindMapSettings,
  error: BatchConflictError,
): MindMapConflictException {
  const added = new Set(operations.flatMap(createdIds));
  const targets = new Map<string, ConflictTarget>();
  let mapConflict = error instanceof MindMapVersionConflictException;
  if (error instanceof MissingTargetSignal) targets.set(error.targetId, error.target);
  else if (error instanceof TopicVersionConflictException) targets.set(error.topicId, 'TOPIC');
  else if (error instanceof RelationshipVersionConflictException)
    targets.set(error.relationshipId, 'RELATIONSHIP');
  else if (error instanceof RangeVersionConflictException)
    targets.set(error.rangeId, state.storedRanges.get(error.rangeId)?.kind ?? 'BOUNDARY');
  for (const op of operations) {
    if (op.type === 'UPDATE_MAP') {
      if (op.expectedVersion !== storedSettings.version) mapConflict = true;
      continue;
    }
    const target = versionedTarget(op);
    if (!target || added.has(target.id)) continue;
    const stored = storedState(state, target.target, target.id);
    const deletedTarget = !target.restore && stored !== undefined && stored.deletedAt !== null;
    if (!stored || stored.version !== target.expectedVersion || deletedTarget)
      targets.set(target.id, target.target);
  }
  const conflicts: MindMapConflict[] = [...targets].map(([id, target]) =>
    conflictOf(state, target, id),
  );
  if (mapConflict) conflicts.push({ target: 'MAP', id: state.boardId, current: storedSettings });
  return new MindMapConflictException(conflicts);
}

/** The versioned target of an operation (what `expectedVersion` refers to); `null` for adds and map settings. */
function versionedTarget(
  op: MindMapOperation,
): { target: ConflictTarget; id: string; expectedVersion: number; restore: boolean } | null {
  if (!('expectedVersion' in op) || op.type === 'UPDATE_MAP') return null;
  const version = { expectedVersion: op.expectedVersion, restore: op.type.startsWith('RESTORE_') };
  if ('topicId' in op) return { target: 'TOPIC', id: op.topicId, ...version };
  if ('relationshipId' in op) return { target: 'RELATIONSHIP', id: op.relationshipId, ...version };
  if ('boundaryId' in op) return { target: 'BOUNDARY', id: op.boundaryId, ...version };
  return { target: 'SUMMARY', id: op.summaryId, ...version };
}

/** Ids an operation creates (they are never conflict targets). */
function createdIds(op: MindMapOperation): string[] {
  if (op.type === 'ADD_TOPIC') return [op.topicId];
  if (op.type === 'ADD_RELATIONSHIP') return [op.relationshipId];
  if (op.type === 'ADD_BOUNDARY') return [op.boundaryId];
  if (op.type === 'ADD_SUMMARY') return [op.summaryId, op.payload.topicId];
  return [];
}

function storedState(
  state: BatchState,
  target: ConflictTarget,
  id: string,
): { version: number; deletedAt: Date | null } | undefined {
  if (target === 'TOPIC') return state.stored.get(id);
  if (target === 'RELATIONSHIP') return state.storedRelationships.get(id);
  const range = state.storedRanges.get(id);
  return range?.kind === target ? range : undefined;
}

function conflictOf(state: BatchState, target: ConflictTarget, id: string): MindMapConflict {
  switch (target) {
    case 'TOPIC': {
      const stored = state.stored.get(id);
      return { target, id, current: stored ? toTopicView(Topic.restore(stored)) : null };
    }
    case 'RELATIONSHIP': {
      const stored = state.storedRelationships.get(id);
      return {
        target,
        id,
        current: stored ? toRelationshipView(Relationship.restore(stored)) : null,
      };
    }
    case 'BOUNDARY': {
      const stored = state.storedRanges.get(id);
      return {
        target,
        id,
        current: stored?.kind === target ? toBoundaryView(TopicRange.restore(stored)) : null,
      };
    }
    case 'SUMMARY': {
      const stored = state.storedRanges.get(id);
      return {
        target,
        id,
        current: stored?.kind === target ? toSummaryView(TopicRange.restore(stored)) : null,
      };
    }
  }
}
