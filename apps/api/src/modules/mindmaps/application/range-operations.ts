import type { MindMapOperation } from '@board/contracts';

import {
  normalizeRange,
  RangeAlreadyExistsException,
  RangeInvalidException,
  RangeNotDeletedException,
  RangeVersionConflictException,
  sameMembers,
  Topic,
  TopicAlreadyExistsException,
  TopicRange,
  type TopicRangeKind,
  type TopicRangeProps,
  type TopicRangeRepository,
  TopicTree,
} from '../domain';
import type { BatchLoader } from './batch-loader';
import { affect, type BatchState, MissingTargetSignal, reportNormalised } from './batch-state';
import type { TopicOperations } from './topic-operations';

export type RangeOperation = Extract<
  MindMapOperation,
  {
    type:
      | 'ADD_BOUNDARY'
      | 'UPDATE_BOUNDARY'
      | 'DELETE_BOUNDARY'
      | 'RESTORE_BOUNDARY'
      | 'ADD_SUMMARY'
      | 'UPDATE_SUMMARY'
      | 'DELETE_SUMMARY'
      | 'RESTORE_SUMMARY';
  }
>;

/** Summary topics have no place among siblings; this key only satisfies the column. */
const SUMMARY_TOPIC_ORDER_KEY = 'a0';

/**
 * Boundary and summary operations of a batch, and the end-of-batch range rule: members are always the longest
 * contiguous run of live ordinary children of the parent, after topics that became children between members joined
 * (`normalizeRange`, ruling S12). A summary owns its summary topic: adding
 * creates it, deleting deletes its subtree, restoring restores the topic only.
 */
export class RangeOperations {
  constructor(
    private readonly ranges: TopicRangeRepository,
    private readonly loader: BatchLoader,
    private readonly topics: TopicOperations,
  ) {}

  async apply(state: BatchState, op: RangeOperation): Promise<void> {
    switch (op.type) {
      case 'ADD_BOUNDARY':
        await this.add(state, {
          id: op.boundaryId,
          kind: 'BOUNDARY',
          parentTopicId: op.payload.parentTopicId,
          memberIds: op.payload.memberIds,
          title: op.payload.title,
          topicId: null,
        });
        return;
      case 'ADD_SUMMARY':
        return this.addSummary(state, op);
      case 'UPDATE_BOUNDARY':
      case 'UPDATE_SUMMARY':
        return this.update(state, op);
      case 'DELETE_BOUNDARY':
      case 'DELETE_SUMMARY':
        return this.delete(state, this.requireLive(state, op));
      case 'RESTORE_BOUNDARY':
      case 'RESTORE_SUMMARY':
        return this.restore(state, op);
    }
  }

  /**
   * End of batch: every live range of an affected parent keeps the longest contiguous run of its members (topics that
   * became children of the parent in this batch and sit between members join first – ruling S12), or is deleted (with its summary topic subtree) when none is left. Deleting a summary topic subtree affects more parents,
   * so this repeats until nothing changes.
   */
  async normalise(state: BatchState): Promise<void> {
    while (state.affectedParents.size > 0) {
      const parents = new Set(state.affectedParents);
      state.affectedParents.clear();
      this.loader.adoptRanges(
        state,
        await this.ranges.findLiveByParents(state.boardId, [...parents]),
      );
      for (const range of [...state.ranges.values()]) {
        if (range.deletedAt !== null || !parents.has(range.parentTopicId)) continue;
        const children = await this.loader.orderedChildren(state, range.parentTopicId);
        const memberIds = normalizeRange(
          range.memberIds,
          children,
          newcomers(state, range.parentTopicId, children),
          {
            parentOf: (id) => liveParentOf(state, id),
            parentBefore: (id) => liveParentBefore(state, id),
            membersBefore: state.storedRanges.get(range.id)?.memberIds,
          },
        );
        if (memberIds.length === 0) {
          await this.delete(state, range);
          continue;
        }
        if (sameMembers(memberIds, range.memberIds)) continue;
        range.setMembers(memberIds, state.now);
        state.changedRanges.set(range.id, range);
        reportNormalised(state, range.id);
      }
    }
  }

  /** Creates a boundary or summary over the normalised members (`RANGE_INVALID` when none is left). */
  private async add(
    state: BatchState,
    input: Omit<TopicRangeProps, 'boardId' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>,
  ): Promise<TopicRange> {
    if (state.ranges.has(input.id)) throw new RangeAlreadyExistsException();
    const memberIds = await this.normalisedMembers(
      state,
      input.id,
      input.parentTopicId,
      input.memberIds,
    );
    const range = TopicRange.create({
      ...input,
      boardId: state.boardId,
      memberIds,
      now: state.now,
    });
    state.ranges.set(range.id, range);
    state.changedRanges.set(range.id, range);
    return range;
  }

  /** Also creates the summary topic under the summary's parent (beside the first member when that is the root). */
  private async addSummary(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'ADD_SUMMARY' }>,
  ): Promise<void> {
    const { summaryId, payload } = op;
    if (state.working.has(payload.topicId)) throw new TopicAlreadyExistsException();
    const summary = await this.add(state, {
      id: summaryId,
      kind: 'SUMMARY',
      parentTopicId: payload.parentTopicId,
      memberIds: payload.memberIds,
      title: '',
      topicId: payload.topicId,
    });
    this.topics.reserveLiveTopic(state);
    const parentIsRoot = payload.parentTopicId === state.boardId;
    const firstMember = state.working.get(summary.memberIds[0]!);
    const topic = Topic.create({
      id: payload.topicId,
      boardId: state.boardId,
      parentId: payload.parentTopicId,
      orderKey: SUMMARY_TOPIC_ORDER_KEY,
      side: TopicTree.sideFor(parentIsRoot, firstMember?.side ?? null),
      title: payload.title,
      summaryId,
      actorId: state.actor,
      now: state.now,
    });
    state.working.set(topic.id, topic);
    state.changed.set(topic.id, topic);
  }

  private async update(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'UPDATE_BOUNDARY' | 'UPDATE_SUMMARY' }>,
  ): Promise<void> {
    const range = this.requireLive(state, op);
    const changes: { title?: string; memberIds?: string[] } = { ...op.payload.changes };
    if (changes.memberIds !== undefined)
      changes.memberIds = await this.normalisedMembers(
        state,
        range.id,
        range.parentTopicId,
        changes.memberIds,
      );
    const changesTitle = changes.title !== undefined && changes.title !== range.title;
    const changesMembers =
      changes.memberIds !== undefined && !sameMembers(changes.memberIds, range.memberIds);
    // Same rule as UPDATE_TOPIC: unchanged values bump no version and report nothing.
    if (!changesTitle && !changesMembers) return;
    range.update(changes, state.now);
    state.changedRanges.set(range.id, range);
  }

  /** Deletes a range; a summary takes its summary topic subtree with it. */
  private async delete(state: BatchState, range: TopicRange): Promise<void> {
    range.delete(state.now);
    state.changedRanges.set(range.id, range);
    if (range.topicId === null) return;
    await this.loader.loadTopics(state, [range.topicId]);
    const topic = state.working.get(range.topicId);
    if (topic?.deletedAt === null) await this.topics.deleteSubtree(state, topic);
  }

  /**
   * Restores a range (its members are re-normalised at the end of the batch); a summary also restores its summary
   * topic, in place: the topic's own descendants are restored by their own `RESTORE_TOPIC`. While the parent is
   * deleted, nothing is restored (as `RESTORE_TOPIC` of a summary topic): the range and its summary topic are reported
   * unchanged with `RANGE_NORMALISED`, so a client that restored them optimistically sees them deleted, and no live
   * topic slot is taken.
   */
  private async restore(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'RESTORE_BOUNDARY' | 'RESTORE_SUMMARY' }>,
  ): Promise<void> {
    const { kind, id } = rangeTarget(op);
    const range = rangeOfKind(state, kind, id);
    if (!range) throw new MissingTargetSignal(kind, id);
    range.requireVersion(op.expectedVersion);
    if (range.deletedAt === null) throw new RangeNotDeletedException(range.id);
    await this.loader.loadTopics(state, [range.parentTopicId]);
    if (state.working.get(range.parentTopicId)?.deletedAt !== null) {
      state.changedRanges.set(range.id, range);
      if (range.topicId !== null) {
        await this.loader.loadTopics(state, [range.topicId]);
        const topic = state.working.get(range.topicId);
        if (topic) state.changed.set(topic.id, topic);
      }
      reportNormalised(state, range.id);
      return;
    }
    range.undelete(state.now);
    state.changedRanges.set(range.id, range);
    affect(state, range.parentTopicId);
    if (range.topicId === null) return;
    await this.loader.loadTopics(state, [range.topicId]);
    const topic = state.working.get(range.topicId);
    if (topic?.deletedAt === null || topic === undefined) return;
    this.topics.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
  }

  private requireLive(
    state: BatchState,
    op: Extract<
      MindMapOperation,
      { type: 'UPDATE_BOUNDARY' | 'UPDATE_SUMMARY' | 'DELETE_BOUNDARY' | 'DELETE_SUMMARY' }
    >,
  ): TopicRange {
    const { kind, id } = rangeTarget(op);
    const range = rangeOfKind(state, kind, id);
    if (!range) throw new MissingTargetSignal(kind, id);
    range.requireVersion(op.expectedVersion);
    if (range.deletedAt !== null) throw new RangeVersionConflictException(range.id);
    return range;
  }

  /** The requested members normalised against the parent's current children; never empty. */
  private async normalisedMembers(
    state: BatchState,
    rangeId: string,
    parentTopicId: string,
    requested: readonly string[],
  ): Promise<string[]> {
    const memberIds = normalizeRange(
      requested,
      await this.loader.orderedChildren(state, parentTopicId),
    );
    if (memberIds.length === 0) throw new RangeInvalidException(rangeId);
    if (!sameMembers(memberIds, requested)) reportNormalised(state, rangeId);
    return memberIds;
  }
}

function rangeTarget(op: { boundaryId: string } | { summaryId: string }): {
  kind: TopicRangeKind;
  id: string;
} {
  return 'boundaryId' in op
    ? { kind: 'BOUNDARY', id: op.boundaryId }
    : { kind: 'SUMMARY', id: op.summaryId };
}

/** Boundaries and summaries share one id space: a summary is not a boundary with the same id. */
function rangeOfKind(state: BatchState, kind: TopicRangeKind, id: string): TopicRange | undefined {
  const range = state.ranges.get(id);
  return range?.kind === kind ? range : undefined;
}

/**
 * Children of `parentId` that were not its live children before the batch (added, moved in, restored): the newcomers
 * of `normalizeRange`. Every child is loaded, so `stored` holds its state before the batch unless the batch created it.
 */
function newcomers(state: BatchState, parentId: string, children: readonly string[]): Set<string> {
  return new Set(
    children.filter((id) => {
      const before = state.stored.get(id);
      return before === undefined || before.deletedAt !== null || before.parentId !== parentId;
    }),
  );
}

/** The current parent of a live topic of the batch (`undefined` when not loaded or deleted): wrappers (S12b). */
function liveParentOf(state: BatchState, topicId: string): string | null | undefined {
  const topic = state.working.get(topicId);
  return topic?.deletedAt === null ? topic.parentId : undefined;
}

/** The parent of a topic before the batch (`undefined` when created in the batch or deleted): unwrap (S12c). */
function liveParentBefore(state: BatchState, topicId: string): string | null | undefined {
  const before = state.stored.get(topicId);
  return before?.deletedAt === null ? before.parentId : undefined;
}
