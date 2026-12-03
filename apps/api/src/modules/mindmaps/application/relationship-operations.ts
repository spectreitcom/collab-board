import { MAX_RELATIONSHIPS_PER_MAP, type MindMapOperation } from '@board/contracts';

import {
  Relationship,
  RelationshipAlreadyExistsException,
  RelationshipLimitExceededException,
  RelationshipNotDeletedException,
  type RelationshipRepository,
  RelationshipVersionConflictException,
  TopicNotFoundException,
} from '../domain';
import type { BatchLoader } from './batch-loader';
import { type BatchState, MissingTargetSignal } from './batch-state';

export type RelationshipOperation = Extract<
  MindMapOperation,
  {
    type:
      'ADD_RELATIONSHIP' | 'UPDATE_RELATIONSHIP' | 'DELETE_RELATIONSHIP' | 'RESTORE_RELATIONSHIP';
  }
>;

/**
 * Relationship operations of a batch. Endpoints must be topics of the map; a relationship added or restored while an
 * endpoint is deleted is skipped (`RELATIONSHIP_DROPPED`), never rejecting the batch. At most
 * `MAX_RELATIONSHIPS_PER_MAP` live relationships.
 */
export class RelationshipOperations {
  constructor(
    private readonly relationships: RelationshipRepository,
    private readonly loader: BatchLoader,
  ) {}

  async apply(state: BatchState, op: RelationshipOperation): Promise<void> {
    switch (op.type) {
      case 'ADD_RELATIONSHIP':
        return this.add(state, op);
      case 'UPDATE_RELATIONSHIP': {
        const relationship = this.requireLive(state, op);
        if (!relationship.changes(op.payload.changes)) return;
        relationship.update(op.payload.changes, state.now);
        state.changedRelationships.set(relationship.id, relationship);
        return;
      }
      case 'DELETE_RELATIONSHIP': {
        const relationship = this.requireLive(state, op);
        relationship.delete(state.now);
        state.changedRelationships.set(relationship.id, relationship);
        state.liveRelationships -= 1;
        return;
      }
      case 'RESTORE_RELATIONSHIP':
        return this.restore(state, op);
    }
  }

  /** Soft-deletes the live relationships (stored or in-batch) with an endpoint among the topics. */
  async deleteTouching(state: BatchState, topicIds: readonly string[]): Promise<void> {
    this.loader.adoptRelationships(
      state,
      await this.relationships.findLiveTouching(state.boardId, topicIds),
    );
    const deleted = new Set(topicIds);
    for (const relationship of state.relationships.values()) {
      if (relationship.deletedAt !== null || !relationship.touches(deleted)) continue;
      relationship.delete(state.now);
      state.changedRelationships.set(relationship.id, relationship);
      state.liveRelationships -= 1;
    }
  }

  private async add(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'ADD_RELATIONSHIP' }>,
  ): Promise<void> {
    const { relationshipId, payload } = op;
    if (state.relationships.has(relationshipId)) throw new RelationshipAlreadyExistsException();
    const endpoints = [payload.fromTopicId, payload.toTopicId];
    await this.loader.loadTopics(state, endpoints);
    for (const endpoint of endpoints)
      if (!state.working.has(endpoint)) throw new TopicNotFoundException(endpoint);
    // An endpoint deleted meanwhile: same outcome as restoring a relationship whose endpoint is gone.
    if (!this.endpointsLive(state, payload.fromTopicId, payload.toTopicId)) {
      state.resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId });
      return;
    }
    this.reserve(state);
    const relationship = Relationship.create({
      id: relationshipId,
      boardId: state.boardId,
      ...payload,
      now: state.now,
    });
    state.relationships.set(relationshipId, relationship);
    state.changedRelationships.set(relationshipId, relationship);
  }

  /** A restore never rejects the batch for a missing endpoint: the relationship is skipped (`RELATIONSHIP_DROPPED`). */
  private async restore(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'RESTORE_RELATIONSHIP' }>,
  ): Promise<void> {
    const relationship = state.relationships.get(op.relationshipId);
    if (!relationship) throw new MissingTargetSignal('RELATIONSHIP', op.relationshipId);
    relationship.requireVersion(op.expectedVersion);
    if (relationship.deletedAt === null) throw new RelationshipNotDeletedException(relationship.id);
    await this.loader.loadTopics(state, [relationship.fromTopicId, relationship.toTopicId]);
    if (!this.endpointsLive(state, relationship.fromTopicId, relationship.toTopicId)) {
      state.resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId: relationship.id });
      return;
    }
    this.reserve(state);
    relationship.undelete(state.now);
    state.changedRelationships.set(relationship.id, relationship);
  }

  private endpointsLive(state: BatchState, fromTopicId: string, toTopicId: string): boolean {
    return [fromTopicId, toTopicId].every((id) => state.working.get(id)?.deletedAt === null);
  }

  private requireLive(
    state: BatchState,
    op: { relationshipId: string; expectedVersion: number },
  ): Relationship {
    const relationship = state.relationships.get(op.relationshipId);
    if (!relationship) throw new MissingTargetSignal('RELATIONSHIP', op.relationshipId);
    relationship.requireVersion(op.expectedVersion);
    if (relationship.deletedAt !== null)
      throw new RelationshipVersionConflictException(relationship.id);
    return relationship;
  }

  private reserve(state: BatchState): void {
    if (state.liveRelationships + 1 > MAX_RELATIONSHIPS_PER_MAP)
      throw new RelationshipLimitExceededException(MAX_RELATIONSHIPS_PER_MAP);
    state.liveRelationships += 1;
  }
}
