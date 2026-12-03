import { MAX_TOPICS_PER_MAP, type MindMapOperation } from '@board/contracts';

import type { AssetDirectory } from '../../../shared/application';
import {
  type AncestorChain,
  RootTopicImmutableException,
  SummaryTopicFixedException,
  Topic,
  TopicAlreadyExistsException,
  TopicAssetNotUsableException,
  TopicLimitExceededException,
  TopicNotDeletedException,
  TopicNotFoundException,
  TopicParentRequiredException,
  type TopicRepository,
  TopicTree,
  TopicVersionConflictException,
} from '../domain';
import type { BatchLoader } from './batch-loader';
import { affect, type BatchState, MissingTargetSignal, reportNormalised } from './batch-state';
import type { RelationshipOperations } from './relationship-operations';

export type TopicOperation = Extract<
  MindMapOperation,
  { type: 'ADD_TOPIC' | 'UPDATE_TOPIC' | 'MOVE_TOPIC' | 'DELETE_TOPIC' | 'RESTORE_TOPIC' }
>;

/** Upper bound of a parent walk; deeper chains can only come from corrupt data. */
const MAX_CHAIN_LENGTH = MAX_TOPICS_PER_MAP + 1;

/**
 * Topic operations of a batch. Adding or moving children never needs the parent's version. A parent deleted meanwhile
 * re-attaches the topic to its nearest live ancestor (the root when the whole chain is deleted); a move that would
 * create a cycle is skipped. Both are reported in `resolutions`. Every add, move, delete and restore marks the parents
 * whose ranges must be re-normalised. A summary topic is deleted and restored together with its summary.
 */
export class TopicOperations {
  constructor(
    private readonly topics: TopicRepository,
    private readonly assets: AssetDirectory,
    private readonly loader: BatchLoader,
    private readonly relationships: RelationshipOperations,
  ) {}

  async apply(state: BatchState, op: TopicOperation): Promise<void> {
    switch (op.type) {
      case 'ADD_TOPIC':
        return this.add(state, op);
      case 'UPDATE_TOPIC': {
        const topic = this.requireLive(state, op.topicId, op.expectedVersion);
        const { changes } = op.payload;
        // An update that changes nothing is validated but not applied: no version bump, not reported.
        if (!topic.changes(changes)) return;
        // Clearing or keeping the image needs no lookup; a new one must be a READY asset of this board, or one a live
        // topic of this map already shows (Ruling P9: copies inside a duplicated map, whose topics keep the source
        // board's assets — the reference exists on this map already, no new access is granted).
        if (changes.image && changes.image.assetId !== topic.image?.assetId)
          await this.requireUsableImage(state.boardId, changes.image.assetId);
        topic.update(changes, state.actor, state.now);
        state.changed.set(topic.id, topic);
        return;
      }
      case 'MOVE_TOPIC':
        return this.move(state, op);
      case 'DELETE_TOPIC':
        return this.deleteSubtree(state, this.requireLive(state, op.topicId, op.expectedVersion));
      case 'RESTORE_TOPIC':
        return this.restore(state, op.topicId, op.expectedVersion);
    }
  }

  /**
   * Soft-deletes the topic and its whole live subtree with the same timestamp, including topics added or moved under
   * it earlier in the batch (`liveDescendantIds` stops at deleted topics, which were deleted with their subtree). Then
   * deletes the live relationships touching a deleted topic and the summaries of deleted summary topics.
   */
  async deleteSubtree(state: BatchState, topic: Topic): Promise<void> {
    topic.delete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    state.liveCount -= 1;

    const deleted = [topic];
    const deletedIds = [topic.id];
    let expand = [topic.id];
    while (expand.length > 0) {
      for (const id of expand) {
        const descendants = await this.topics.liveDescendantIds(state.boardId, id);
        for (const d of descendants) state.covered.add(d);
        await this.loader.loadTopics(state, descendants);
      }
      expand = [];
      const liveChildren = new Map<string, Topic[]>();
      for (const candidate of state.working.values()) {
        if (candidate.deletedAt !== null || candidate.parentId === null) continue;
        const siblings = liveChildren.get(candidate.parentId) ?? [];
        siblings.push(candidate);
        liveChildren.set(candidate.parentId, siblings);
      }
      const queue = [...deletedIds];
      for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
        for (const child of liveChildren.get(id) ?? []) {
          if (child.deletedAt !== null) continue;
          child.delete(state.actor, state.now);
          state.changed.set(child.id, child);
          state.liveCount -= 1;
          deleted.push(child);
          deletedIds.push(child.id);
          queue.push(child.id);
          // Topics moved here in this batch: their stored subtree is not loaded yet.
          if (!state.covered.has(child.id)) expand.push(child.id);
        }
      }
    }

    for (const t of deleted) affect(state, t.parentId);
    await this.relationships.deleteTouching(state, deletedIds);
    const summaryIds = deleted.flatMap((t) => (t.summaryId === null ? [] : [t.summaryId]));
    await this.loader.loadRanges(state, summaryIds);
    for (const summaryId of summaryIds) {
      const summary = state.ranges.get(summaryId);
      if (summary?.deletedAt !== null || summary.kind !== 'SUMMARY') continue;
      summary.delete(state.now);
      state.changedRanges.set(summary.id, summary);
    }
  }

  /** Counts a topic becoming live (add or restore) against the per-map limit. */
  reserveLiveTopic(state: BatchState): void {
    if (state.liveCount + 1 > MAX_TOPICS_PER_MAP)
      throw new TopicLimitExceededException(MAX_TOPICS_PER_MAP);
    state.liveCount += 1;
  }

  private async requireUsableImage(boardId: string, assetId: string): Promise<void> {
    const asset = await this.assets.find(assetId);
    if (asset?.boardId === boardId && asset.status === 'READY') return;
    if (await this.topics.liveReferencesImage(boardId, assetId)) return;
    throw new TopicAssetNotUsableException();
  }

  private async add(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'ADD_TOPIC' }>,
  ): Promise<void> {
    const { topicId, payload } = op;
    // The working set holds every stored topic of this map with a target id, deleted ones included. Ids are unique
    // per board only, so an id used on another map is fine.
    if (state.working.has(topicId)) throw new TopicAlreadyExistsException();
    this.reserveLiveTopic(state);
    if (payload.parentId === null) throw new TopicParentRequiredException(topicId);
    const parent = await this.resolveParent(state, topicId, payload.parentId);
    const topic = Topic.create({
      id: topicId,
      boardId: state.boardId,
      parentId: parent.parentId,
      orderKey: payload.orderKey,
      side: TopicTree.sideFor(parent.parentId === state.boardId, payload.side),
      title: payload.title,
      actorId: state.actor,
      now: state.now,
    });
    state.working.set(topicId, topic);
    state.changed.set(topicId, topic);
    affect(state, parent.parentId);
  }

  private async move(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'MOVE_TOPIC' }>,
  ): Promise<void> {
    const topic = this.requireLive(state, op.topicId, op.expectedVersion);
    // Checked before the cycle test: every chain contains the root, so moving it would read as a cycle.
    if (topic.isRoot) throw new RootTopicImmutableException();
    const oldParentId = topic.parentId;
    const { parentId, floatingPosition } = op.payload;
    if (parentId === null) {
      if (floatingPosition === null) throw new TopicParentRequiredException(topic.id);
      topic.detach(floatingPosition, op.payload.orderKey, state.actor, state.now);
      affect(state, oldParentId);
      state.changed.set(topic.id, topic);
      return;
    }
    // Checked before the cycle test as well: a summary topic is never moved, whatever the target.
    if (topic.summaryId !== null && parentId !== oldParentId)
      throw new SummaryTopicFixedException();
    const chain = await this.chainOf(state, parentId);
    if (chain[0]?.id !== parentId) throw new TopicNotFoundException(parentId);
    if (TopicTree.createsCycle(topic.id, chain)) {
      state.resolutions.push({ topicId: topic.id, kind: 'MOVE_REJECTED', parentId: oldParentId });
      return;
    }
    const parent = this.resolveChain(state, parentId, chain);
    if (parent.reattached) {
      state.resolutions.push({ topicId: topic.id, kind: 'REATTACHED', parentId: parent.parentId });
    }
    topic.attach(
      {
        parentId: parent.parentId,
        orderKey: op.payload.orderKey,
        side: TopicTree.sideFor(parent.parentId === state.boardId, op.payload.side),
      },
      state.actor,
      state.now,
    );
    affect(state, oldParentId, parent.parentId);
    state.changed.set(topic.id, topic);
  }

  private async restore(
    state: BatchState,
    topicId: string,
    expectedVersion: number,
  ): Promise<void> {
    const topic = state.working.get(topicId);
    if (!topic) throw new MissingTargetSignal('TOPIC', topicId);
    topic.requireVersion(expectedVersion);
    if (topic.deletedAt === null) throw new TopicNotDeletedException(topic.id);
    if (topic.summaryId !== null) return this.restoreSummaryTopic(state, topic, topic.summaryId);
    this.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    if (topic.parentId === null) return;
    affect(state, topic.parentId);
    const chain = await this.chainOf(state, topic.parentId);
    const parent = this.resolveChain(state, topic.parentId, chain);
    if (!parent.reattached) return;
    state.resolutions.push({ topicId: topic.id, kind: 'REATTACHED', parentId: parent.parentId });
    topic.attach(
      {
        parentId: parent.parentId,
        orderKey: topic.orderKey,
        side: TopicTree.sideFor(parent.parentId === state.boardId, topic.side),
      },
      state.actor,
      state.now,
    );
    affect(state, parent.parentId);
  }

  /**
   * A summary topic is restored together with its summary (whose members the end of the batch re-normalises, deleting
   * both again when none is left), and never re-attached: while its parent is deleted, the topic and its summary stay
   * deleted and the restore is reported as `RANGE_NORMALISED` for the summary — the batch is never rejected.
   */
  private async restoreSummaryTopic(
    state: BatchState,
    topic: Topic,
    summaryId: string,
  ): Promise<void> {
    const { parentId } = topic;
    if (parentId !== null) await this.loader.loadTopics(state, [parentId]);
    if (parentId === null || state.working.get(parentId)?.deletedAt !== null) {
      // Reported unchanged (no version bump) so a client that restored them optimistically sees them deleted.
      state.changed.set(topic.id, topic);
      await this.loader.loadRanges(state, [summaryId]);
      const summary = state.ranges.get(summaryId);
      if (summary?.kind === 'SUMMARY') state.changedRanges.set(summary.id, summary);
      reportNormalised(state, summaryId);
      return;
    }
    this.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    affect(state, parentId);
    await this.loader.loadRanges(state, [summaryId]);
    const summary = state.ranges.get(summaryId);
    if (summary?.kind !== 'SUMMARY' || summary.deletedAt === null) return;
    summary.undelete(state.now);
    state.changedRanges.set(summary.id, summary);
  }

  /**
   * Target of UPDATE / MOVE / DELETE: must exist and be at `expectedVersion`. A deleted topic is reported like a
   * stale version, with its current (deleted) state — as canvas does for `ElementDeletedException`.
   */
  private requireLive(state: BatchState, topicId: string, expectedVersion: number): Topic {
    const topic = state.working.get(topicId);
    if (!topic) throw new MissingTargetSignal('TOPIC', topicId);
    topic.requireVersion(expectedVersion);
    if (topic.deletedAt !== null) throw new TopicVersionConflictException(topic.id);
    return topic;
  }

  /** Resolves the parent for an ADD; a parent that is not on this map is `TopicNotFoundException`. */
  private async resolveParent(
    state: BatchState,
    topicId: string,
    parentId: string,
  ): Promise<{ parentId: string; reattached: boolean }> {
    const parent = this.resolveChain(state, parentId, await this.chainOf(state, parentId));
    if (parent.reattached) {
      state.resolutions.push({ topicId, kind: 'REATTACHED', parentId: parent.parentId });
    }
    return parent;
  }

  /**
   * `TopicTree.resolveParent` trusts the chain: it must start at the requested parent (else the parent is not on this
   * map). A chain without a live topic ends at a deleted floating topic: the topic goes to the root.
   */
  private resolveChain(
    state: BatchState,
    parentId: string,
    chain: AncestorChain,
  ): { parentId: string; reattached: boolean } {
    if (chain[0]?.id !== parentId) throw new TopicNotFoundException(parentId);
    if (!chain.some((entry) => entry.deletedAt === null))
      return { parentId: state.boardId, reattached: true };
    return TopicTree.resolveParent(parentId, chain);
  }

  /**
   * The topic followed by its ancestors as the batch sees them: topics of the working set use their in-memory
   * parent; the rest of the chain comes from `ancestorChain` (stored state, unchanged by the batch).
   */
  private async chainOf(state: BatchState, topicId: string): Promise<AncestorChain> {
    const chain: { id: string; deletedAt: Date | null }[] = [];
    const seen = new Set<string>();
    let next: string | null = topicId;
    while (next !== null && !seen.has(next) && chain.length < MAX_CHAIN_LENGTH) {
      const topic = state.working.get(next);
      if (topic) {
        seen.add(next);
        chain.push({ id: topic.id, deletedAt: topic.deletedAt });
        next = topic.parentId;
        continue;
      }
      const stored = await this.topics.ancestorChain(state.boardId, next);
      next = null;
      for (const entry of stored) {
        if (state.working.has(entry.id)) {
          next = entry.id;
          break;
        }
        if (seen.has(entry.id)) break;
        seen.add(entry.id);
        chain.push(entry);
      }
    }
    return chain;
  }
}
