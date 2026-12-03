import {
  compareSiblings,
  type Relationship,
  type RelationshipRepository,
  type Topic,
  type TopicRange,
  type TopicRangeRepository,
  type TopicRepository,
} from '../domain';
import type { BatchState } from './batch-state';

/**
 * Brings stored topics, relationships and ranges of the map into a batch's working sets. Never replaces an in-batch
 * state: what the batch already changed wins over the stored row.
 */
export class BatchLoader {
  constructor(
    private readonly topics: TopicRepository,
    private readonly relationships: RelationshipRepository,
    private readonly ranges: TopicRangeRepository,
  ) {}

  /** Adds topics of this map (deleted included) to the working set. */
  async loadTopics(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.working.has(id));
    if (unknown.length === 0) return;
    this.adoptTopics(
      state,
      await this.topics.findByIds(state.boardId, unknown, { includeDeleted: true }),
    );
  }

  adoptTopics(state: BatchState, topics: readonly Topic[]): void {
    for (const topic of topics) {
      if (state.working.has(topic.id)) continue;
      state.working.set(topic.id, topic);
      state.stored.set(topic.id, topic.toSnapshot());
    }
  }

  async loadRelationships(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.relationships.has(id));
    if (unknown.length === 0) return;
    this.adoptRelationships(state, await this.relationships.findByIds(state.boardId, unknown));
  }

  adoptRelationships(state: BatchState, relationships: readonly Relationship[]): void {
    for (const relationship of relationships) {
      if (state.relationships.has(relationship.id)) continue;
      state.relationships.set(relationship.id, relationship);
      state.storedRelationships.set(relationship.id, relationship.toSnapshot());
    }
  }

  async loadRanges(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.ranges.has(id));
    if (unknown.length === 0) return;
    this.adoptRanges(state, await this.ranges.findByIds(state.boardId, unknown));
  }

  adoptRanges(state: BatchState, ranges: readonly TopicRange[]): void {
    for (const range of ranges) {
      if (state.ranges.has(range.id)) continue;
      state.ranges.set(range.id, range);
      state.storedRanges.set(range.id, range.toSnapshot());
    }
  }

  /**
   * Ids of the live ordinary children (summary topics excluded) of a live parent, in sibling order, as the batch sees
   * them. A missing or deleted parent has none.
   */
  async orderedChildren(state: BatchState, parentId: string): Promise<string[]> {
    await this.loadTopics(state, [parentId]);
    if (state.working.get(parentId)?.deletedAt !== null) return [];
    if (!state.childrenLoaded.has(parentId)) {
      state.childrenLoaded.add(parentId);
      this.adoptTopics(state, await this.topics.liveChildrenOrdered(state.boardId, parentId));
    }
    return [...state.working.values()]
      .filter((t) => t.parentId === parentId && t.deletedAt === null && t.summaryId === null)
      .sort(compareSiblings)
      .map((t) => t.id);
  }
}
