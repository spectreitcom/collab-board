import {
  type CommittedMindMapOperation,
  MAX_RELATIONSHIPS_PER_MAP,
  MAX_TOPICS_PER_MAP,
  type MindMapConflict,
  type MindMapOperation,
  type MindMapOperationRequest,
  type MindMapOperationResult,
  type MindMapSettings,
  type TopicResolution,
} from '@board/contracts';
import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import {
  ASSET_DIRECTORY,
  type AssetDirectory,
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../shared/application';
import type { UserId } from '../../../shared/domain';
import {
  type AncestorChain,
  BatchBoardMismatchException,
  compareSiblings,
  MIND_MAP_JOURNAL,
  MIND_MAP_REPOSITORY,
  type MindMap,
  type MindMapJournal,
  type MindMapJournalResult,
  type MindMapRepository,
  MindMapOperationIdReusedException,
  MindMapVersionConflictException,
  normalizeRange,
  RANGE_REPOSITORY,
  RangeAlreadyExistsException,
  RangeInvalidException,
  RangeNotDeletedException,
  RangeVersionConflictException,
  Relationship,
  RELATIONSHIP_REPOSITORY,
  RelationshipAlreadyExistsException,
  RelationshipLimitExceededException,
  RelationshipNotDeletedException,
  type RelationshipProps,
  type RelationshipRepository,
  RelationshipVersionConflictException,
  RootTopicImmutableException,
  sameMembers,
  SummaryTopicFixedException,
  Topic,
  TopicAlreadyExistsException,
  TopicAssetNotUsableException,
  TopicLimitExceededException,
  TopicNotDeletedException,
  TopicNotFoundException,
  TopicParentRequiredException,
  type TopicProps,
  TopicRange,
  type TopicRangeKind,
  type TopicRangeProps,
  type TopicRangeRepository,
  TOPIC_REPOSITORY,
  type TopicRepository,
  TopicTree,
  TopicVersionConflictException,
} from '../domain';
import { MindMapOperationsAppliedEvent } from './events';
import { MindMapAccess } from './mindmap-access';
import {
  journalSettingsToView,
  journalStructureToViews,
  journalTopicsToViews,
  MindMapConflictException,
  toBoundaryView,
  toJournalTopic,
  toRelationshipView,
  toSettingsView,
  toSummaryView,
  toTopicView,
} from './views';

export class ApplyMindMapOperationsCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly batch: MindMapOperationRequest,
  ) {}
}

type ConflictTarget = 'TOPIC' | 'RELATIONSHIP' | TopicRangeKind;

/** Raised inside the batch for a target that does not exist on the map (reported with `current: null`). */
class MissingTargetSignal extends Error {
  constructor(
    readonly target: ConflictTarget,
    readonly targetId: string,
  ) {
    super('missing target');
  }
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

/** Summary topics have no place among siblings; this key only satisfies the column. */
const SUMMARY_TOPIC_ORDER_KEY = 'a0';

/** Upper bound of a parent walk; deeper chains can only come from corrupt data. */
const MAX_CHAIN_LENGTH = MAX_TOPICS_PER_MAP + 1;

/** State of one batch: the in-memory working set later operations see, and what changed. */
interface BatchState {
  readonly boardId: string;
  readonly actor: UserId;
  readonly now: Date;
  readonly map: MindMap;
  /** Topics loaded or created so far (deleted ones included); mutated by the operations. */
  readonly working: Map<string, Topic>;
  /** Stored states of loaded topics before the batch, for conflict responses. */
  readonly stored: Map<string, TopicProps>;
  readonly changed: Map<string, Topic>;
  readonly resolutions: TopicResolution[];
  /** Ids returned by a `liveDescendantIds` query: their stored subtrees are already loaded. */
  readonly covered: Set<string>;
  /** Parents whose stored live children are already in `working`. */
  readonly childrenLoaded: Set<string>;
  /** Live topics on the map as the batch sees them (only maintained when the batch adds, deletes or restores). */
  liveCount: number;
  settingsChanged: boolean;
  /** Relationships loaded or created so far (deleted ones included), their stored states and the changed ones. */
  readonly relationships: Map<string, Relationship>;
  readonly storedRelationships: Map<string, RelationshipProps>;
  readonly changedRelationships: Map<string, Relationship>;
  /** Live relationships on the map as the batch sees them (only loaded when the batch adds or restores one). */
  liveRelationships: number;
  /** Boundaries and summaries, as for relationships. */
  readonly ranges: Map<string, TopicRange>;
  readonly storedRanges: Map<string, TopicRangeProps>;
  readonly changedRanges: Map<string, TopicRange>;
  /** Parents whose children moved, were deleted or restored: their live ranges are re-normalised at the end. */
  readonly affectedParents: Set<string>;
}

/**
 * ApplyMindMapOperationsCommand (mirrors ApplyBoardOperationsCommand). In one short transaction: lock the map row
 * (serializes commits per board), return the stored result for an already committed `operationId` (idempotency),
 * apply the operations in order against an in-memory working set (later operations see earlier ones), persist the
 * topics and settings, advance the revision and journal the batch.
 *
 * Concurrency rules: only a stale `expectedVersion` (or a target that is missing or deleted) rejects the batch, with
 * the authoritative states; adding or moving children never needs the parent's version. A parent deleted meanwhile
 * re-attaches the topic to its nearest live ancestor; a move that would create a cycle is skipped. Both are reported
 * in `resolutions`.
 *
 * Structure rules: deleting topics deletes the relationships touching them and the summary of a deleted summary topic;
 * a relationship restored without both endpoints is skipped (`RELATIONSHIP_DROPPED`). At the end of the batch every
 * live boundary/summary of a parent whose children moved, were deleted or restored is normalised to the longest
 * contiguous run of its members (`RANGE_NORMALISED`) or, when none is left, deleted with its summary topic subtree.
 */
@CommandHandler(ApplyMindMapOperationsCommand)
export class ApplyMindMapOperationsHandler implements ICommandHandler<
  ApplyMindMapOperationsCommand,
  MindMapOperationResult
> {
  constructor(
    private readonly access: MindMapAccess,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(MIND_MAP_REPOSITORY) private readonly maps: MindMapRepository,
    @Inject(TOPIC_REPOSITORY) private readonly topics: TopicRepository,
    @Inject(RELATIONSHIP_REPOSITORY) private readonly relationships: RelationshipRepository,
    @Inject(RANGE_REPOSITORY) private readonly ranges: TopicRangeRepository,
    @Inject(MIND_MAP_JOURNAL) private readonly journal: MindMapJournal,
    @Inject(ASSET_DIRECTORY) private readonly assets: AssetDirectory,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: ApplyMindMapOperationsCommand): Promise<MindMapOperationResult> {
    const { batch } = command;
    // Access first: a missing or invisible board is a 404 before any repository is touched.
    const { boardId } = await this.access.requireEditable(command.boardId, command.actorId);
    if (batch.boardId !== boardId) throw new BatchBoardMismatchException();
    const actor = command.actorId as UserId;

    const committed = await this.tx.run(
      async (): Promise<{
        result: MindMapOperationResult;
        operation: CommittedMindMapOperation | null;
      }> => {
        const now = this.clock.now();
        const map = await this.maps.lock(boardId, now);

        const existing = await this.journal.find(boardId, batch.operationId);
        if (existing) {
          if (existing.actorId !== actor) throw new MindMapOperationIdReusedException();
          return {
            result: {
              operationId: batch.operationId,
              revision: existing.revision.toString(),
              topics: journalTopicsToViews(existing.result.topics),
              ...journalStructureToViews(existing.result),
              settings: journalSettingsToView(existing.result.settings),
              resolutions: existing.result.resolutions,
              duplicate: true,
            },
            operation: null,
          };
        }

        const state = await this.apply(boardId, map, batch.operations, actor, now);
        const changed = [...state.changed.values()];
        const changedRelationships = [...state.changedRelationships.values()];
        const changedRanges = [...state.changedRanges.values()];
        await this.topics.saveAll(changed);
        await this.relationships.saveAll(changedRelationships);
        await this.ranges.saveAll(changedRanges);
        const revision = map.advanceRevision(now);
        await this.maps.save(map);

        const topics = changed.map(toTopicView);
        const journalTopics = changed.map((topic) => toJournalTopic(topic.toSnapshot()));
        const structure = {
          relationships: changedRelationships.map(toRelationshipView),
          boundaries: changedRanges.filter((r) => r.kind === 'BOUNDARY').map(toBoundaryView),
          summaries: changedRanges.filter((r) => r.kind === 'SUMMARY').map(toSummaryView),
        };
        const settings: MindMapSettings | null = state.settingsChanged ? toSettingsView(map) : null;
        const types = new Set(batch.operations.map((op) => op.type));
        await this.journal.append({
          operationId: batch.operationId,
          boardId,
          revision,
          baseRevision: BigInt(batch.baseRevision),
          actorId: actor,
          clientId: batch.clientId,
          type: types.size === 1 ? batch.operations[0]!.type : 'BATCH',
          payload: batch.operations,
          result: {
            topics: journalTopics,
            ...structure,
            settings,
            resolutions: state.resolutions,
          } satisfies MindMapJournalResult,
          createdAt: now,
        });
        return {
          result: {
            operationId: batch.operationId,
            revision: revision.toString(),
            topics,
            ...structure,
            settings,
            resolutions: state.resolutions,
            duplicate: false,
          },
          operation: {
            operationId: batch.operationId,
            revision: revision.toString(),
            actorId: actor,
            clientId: batch.clientId,
            operations: batch.operations,
            topics,
            ...structure,
            settings,
            createdAt: now.toISOString(),
          },
        };
      },
    );
    // Published only after the transaction committed: never broadcast uncommitted changes.
    if (committed.operation) {
      this.events.publish(new MindMapOperationsAppliedEvent(boardId, committed.operation));
    }
    return committed.result;
  }

  private async apply(
    boardId: string,
    map: MindMap,
    operations: readonly MindMapOperation[],
    actor: UserId,
    now: Date,
  ): Promise<BatchState> {
    const state: BatchState = {
      boardId,
      actor,
      now,
      map,
      working: new Map(),
      stored: new Map(),
      changed: new Map(),
      resolutions: [],
      covered: new Set(),
      childrenLoaded: new Set(),
      liveCount: 0,
      settingsChanged: false,
      relationships: new Map(),
      storedRelationships: new Map(),
      changedRelationships: new Map(),
      liveRelationships: 0,
      ranges: new Map(),
      storedRanges: new Map(),
      changedRanges: new Map(),
      affectedParents: new Set(),
    };
    const storedSettings = toSettingsView(map);
    await this.load(
      state,
      operations.flatMap((op) =>
        'topicId' in op ? [op.topicId] : op.type === 'ADD_SUMMARY' ? [op.payload.topicId] : [],
      ),
    );
    await this.loadRelationships(
      state,
      operations.flatMap((op) => ('relationshipId' in op ? [op.relationshipId] : [])),
    );
    await this.loadRanges(
      state,
      operations.flatMap((op) =>
        'boundaryId' in op ? [op.boundaryId] : 'summaryId' in op ? [op.summaryId] : [],
      ),
    );
    // Loaded before any effect so that deletions earlier in the batch free room for later adds.
    const types = new Set<string>(operations.map((op) => op.type));
    if (['ADD_TOPIC', 'RESTORE_TOPIC', 'ADD_SUMMARY', 'RESTORE_SUMMARY'].some((t) => types.has(t)))
      state.liveCount = await this.topics.countLive(boardId);
    if (types.has('ADD_RELATIONSHIP') || types.has('RESTORE_RELATIONSHIP'))
      state.liveRelationships = await this.relationships.countLive(boardId);

    try {
      for (const op of operations) await this.applyOne(state, op);
      await this.normaliseRanges(state);
    } catch (error) {
      if (
        error instanceof TopicVersionConflictException ||
        error instanceof MindMapVersionConflictException ||
        error instanceof RelationshipVersionConflictException ||
        error instanceof RangeVersionConflictException ||
        error instanceof MissingTargetSignal
      ) {
        throw this.conflict(state, operations, storedSettings, error);
      }
      throw error;
    }
    return state;
  }

  private async applyOne(state: BatchState, op: MindMapOperation): Promise<void> {
    const { actor, now } = state;
    switch (op.type) {
      case 'ADD_TOPIC':
        return this.add(state, op);
      case 'UPDATE_TOPIC': {
        const topic = this.requireLive(state, op.topicId, op.expectedVersion);
        const { changes } = op.payload;
        // An update that changes nothing is validated but not applied: no version bump, not reported.
        if (!topic.changes(changes)) return;
        // Clearing or keeping the image needs no lookup; a new one must be a READY asset of this board.
        if (changes.image && changes.image.assetId !== topic.image?.assetId)
          await this.requireUsableImage(state.boardId, changes.image.assetId);
        topic.update(changes, actor, now);
        state.changed.set(topic.id, topic);
        return;
      }
      case 'MOVE_TOPIC':
        return this.move(state, op);
      case 'DELETE_TOPIC': {
        const topic = this.requireLive(state, op.topicId, op.expectedVersion);
        return this.deleteSubtree(state, topic);
      }
      case 'RESTORE_TOPIC':
        return this.restore(state, op.topicId, op.expectedVersion);
      case 'UPDATE_MAP': {
        if (op.expectedVersion !== state.map.version) throw new MindMapVersionConflictException();
        const { changes } = op.payload;
        // Same rule as UPDATE_TOPIC: unchanged values bump no version and report no settings.
        if (!state.map.changes(changes)) return;
        state.map.update(changes, op.expectedVersion, now);
        state.settingsChanged = true;
        return;
      }
      case 'ADD_RELATIONSHIP':
        return this.addRelationship(state, op);
      case 'UPDATE_RELATIONSHIP': {
        const relationship = this.requireLiveRelationship(state, op);
        if (!relationship.changes(op.payload.changes)) return;
        relationship.update(op.payload.changes, now);
        state.changedRelationships.set(relationship.id, relationship);
        return;
      }
      case 'DELETE_RELATIONSHIP': {
        const relationship = this.requireLiveRelationship(state, op);
        relationship.delete(now);
        state.changedRelationships.set(relationship.id, relationship);
        state.liveRelationships -= 1;
        return;
      }
      case 'RESTORE_RELATIONSHIP':
        return this.restoreRelationship(state, op);
      case 'ADD_BOUNDARY':
        await this.addRange(state, {
          id: op.boundaryId,
          kind: 'BOUNDARY',
          parentTopicId: op.payload.parentTopicId,
          memberIds: op.payload.memberIds,
          title: op.payload.title,
          topicId: null,
        });
        return;
      case 'UPDATE_BOUNDARY':
      case 'UPDATE_SUMMARY':
        return this.updateRange(state, op);
      case 'DELETE_BOUNDARY':
      case 'DELETE_SUMMARY':
        return this.deleteRange(state, this.requireLiveRange(state, op));
      case 'RESTORE_BOUNDARY':
      case 'RESTORE_SUMMARY':
        return this.restoreRange(state, op);
      case 'ADD_SUMMARY':
        return this.addSummary(state, op);
    }
  }

  private async requireUsableImage(boardId: string, assetId: string): Promise<void> {
    const asset = await this.assets.find(assetId);
    if (asset?.boardId !== boardId || asset.status !== 'READY')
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
      this.affect(state, oldParentId);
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
    this.affect(state, oldParentId, parent.parentId);
    state.changed.set(topic.id, topic);
  }

  /**
   * Soft-deletes the topic and its whole live subtree with the same timestamp, including topics added or moved under
   * it earlier in the batch (`liveDescendantIds` stops at deleted topics, which were deleted with their subtree). Then
   * deletes the live relationships touching a deleted topic and the summaries of deleted summary topics.
   */
  private async deleteSubtree(state: BatchState, topic: Topic): Promise<void> {
    topic.delete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    this.adjustLiveCount(state, -1);

    const deleted = [topic];
    const deletedIds = [topic.id];
    let expand = [topic.id];
    while (expand.length > 0) {
      for (const id of expand) {
        const descendants = await this.topics.liveDescendantIds(state.boardId, id);
        for (const d of descendants) state.covered.add(d);
        await this.load(state, descendants);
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
          this.adjustLiveCount(state, -1);
          deleted.push(child);
          deletedIds.push(child.id);
          queue.push(child.id);
          // Topics moved here in this batch: their stored subtree is not loaded yet.
          if (!state.covered.has(child.id)) expand.push(child.id);
        }
      }
    }

    for (const t of deleted) this.affect(state, t.parentId);
    await this.deleteRelationshipsTouching(state, deletedIds);
    const summaryIds = deleted.flatMap((t) => (t.summaryId === null ? [] : [t.summaryId]));
    await this.loadRanges(state, summaryIds);
    for (const summaryId of summaryIds) {
      const summary = state.ranges.get(summaryId);
      if (summary?.deletedAt !== null || summary.kind !== 'SUMMARY') continue;
      summary.delete(state.now);
      state.changedRanges.set(summary.id, summary);
    }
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
    this.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    if (topic.parentId === null) return;
    this.affect(state, topic.parentId);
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
    this.affect(state, parent.parentId);
  }

  private async addRelationship(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'ADD_RELATIONSHIP' }>,
  ): Promise<void> {
    const { relationshipId, payload } = op;
    if (state.relationships.has(relationshipId)) throw new RelationshipAlreadyExistsException();
    const endpoints = [payload.fromTopicId, payload.toTopicId];
    await this.load(state, endpoints);
    for (const endpoint of endpoints)
      if (!state.working.has(endpoint)) throw new TopicNotFoundException(endpoint);
    // An endpoint deleted meanwhile: same outcome as restoring a relationship whose endpoint is gone.
    if (!this.endpointsLive(state, payload.fromTopicId, payload.toTopicId)) {
      state.resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId });
      return;
    }
    this.reserveLiveRelationship(state);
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
  private async restoreRelationship(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'RESTORE_RELATIONSHIP' }>,
  ): Promise<void> {
    const relationship = state.relationships.get(op.relationshipId);
    if (!relationship) throw new MissingTargetSignal('RELATIONSHIP', op.relationshipId);
    relationship.requireVersion(op.expectedVersion);
    if (relationship.deletedAt === null) throw new RelationshipNotDeletedException(relationship.id);
    await this.load(state, [relationship.fromTopicId, relationship.toTopicId]);
    if (!this.endpointsLive(state, relationship.fromTopicId, relationship.toTopicId)) {
      state.resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId: relationship.id });
      return;
    }
    this.reserveLiveRelationship(state);
    relationship.undelete(state.now);
    state.changedRelationships.set(relationship.id, relationship);
  }

  private endpointsLive(state: BatchState, fromTopicId: string, toTopicId: string): boolean {
    return [fromTopicId, toTopicId].every((id) => state.working.get(id)?.deletedAt === null);
  }

  private async deleteRelationshipsTouching(
    state: BatchState,
    topicIds: readonly string[],
  ): Promise<void> {
    this.adoptRelationships(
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

  private requireLiveRelationship(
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

  private reserveLiveRelationship(state: BatchState): void {
    if (state.liveRelationships + 1 > MAX_RELATIONSHIPS_PER_MAP)
      throw new RelationshipLimitExceededException(MAX_RELATIONSHIPS_PER_MAP);
    state.liveRelationships += 1;
  }

  /** Creates a boundary or summary over the normalised members (`RANGE_INVALID` when none is left). */
  private async addRange(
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
    const summary = await this.addRange(state, {
      id: summaryId,
      kind: 'SUMMARY',
      parentTopicId: payload.parentTopicId,
      memberIds: payload.memberIds,
      title: '',
      topicId: payload.topicId,
    });
    this.reserveLiveTopic(state);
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

  private async updateRange(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'UPDATE_BOUNDARY' | 'UPDATE_SUMMARY' }>,
  ): Promise<void> {
    const range = this.requireLiveRange(state, op);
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
  private async deleteRange(state: BatchState, range: TopicRange): Promise<void> {
    range.delete(state.now);
    state.changedRanges.set(range.id, range);
    if (range.topicId === null) return;
    await this.load(state, [range.topicId]);
    const topic = state.working.get(range.topicId);
    if (topic?.deletedAt === null) await this.deleteSubtree(state, topic);
  }

  /**
   * Restores a range (its members are re-normalised at the end of the batch); a summary also restores its summary
   * topic, in place: the topic's own descendants are restored by their own `RESTORE_TOPIC`.
   */
  private async restoreRange(
    state: BatchState,
    op: Extract<MindMapOperation, { type: 'RESTORE_BOUNDARY' | 'RESTORE_SUMMARY' }>,
  ): Promise<void> {
    const { kind, id } = this.rangeTarget(op);
    const range = this.rangeOfKind(state, kind, id);
    if (!range) throw new MissingTargetSignal(kind, id);
    range.requireVersion(op.expectedVersion);
    if (range.deletedAt === null) throw new RangeNotDeletedException(range.id);
    range.undelete(state.now);
    state.changedRanges.set(range.id, range);
    this.affect(state, range.parentTopicId);
    if (range.topicId === null) return;
    await this.load(state, [range.topicId]);
    const topic = state.working.get(range.topicId);
    if (topic?.deletedAt === null || topic === undefined) return;
    this.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
  }

  private requireLiveRange(
    state: BatchState,
    op: Extract<
      MindMapOperation,
      { type: 'UPDATE_BOUNDARY' | 'UPDATE_SUMMARY' | 'DELETE_BOUNDARY' | 'DELETE_SUMMARY' }
    >,
  ): TopicRange {
    const { kind, id } = this.rangeTarget(op);
    const range = this.rangeOfKind(state, kind, id);
    if (!range) throw new MissingTargetSignal(kind, id);
    range.requireVersion(op.expectedVersion);
    if (range.deletedAt !== null) throw new RangeVersionConflictException(range.id);
    return range;
  }

  private rangeTarget(op: { boundaryId: string } | { summaryId: string }): {
    kind: TopicRangeKind;
    id: string;
  } {
    return 'boundaryId' in op
      ? { kind: 'BOUNDARY', id: op.boundaryId }
      : { kind: 'SUMMARY', id: op.summaryId };
  }

  /** Boundaries and summaries share one id space: a summary is not a boundary with the same id. */
  private rangeOfKind(state: BatchState, kind: TopicRangeKind, id: string): TopicRange | undefined {
    const range = state.ranges.get(id);
    return range?.kind === kind ? range : undefined;
  }

  /** The requested members normalised against the parent's current children; never empty. */
  private async normalisedMembers(
    state: BatchState,
    rangeId: string,
    parentTopicId: string,
    requested: readonly string[],
  ): Promise<string[]> {
    const memberIds = normalizeRange(requested, await this.orderedChildren(state, parentTopicId));
    if (memberIds.length === 0) throw new RangeInvalidException(rangeId);
    if (!sameMembers(memberIds, requested)) this.reportNormalised(state, rangeId);
    return memberIds;
  }

  /**
   * End of batch: every live range of an affected parent keeps the longest contiguous run of its members, or is
   * deleted (with its summary topic subtree) when none is left. Deleting a summary topic subtree affects more parents,
   * so this repeats until nothing changes.
   */
  private async normaliseRanges(state: BatchState): Promise<void> {
    while (state.affectedParents.size > 0) {
      const parents = new Set(state.affectedParents);
      state.affectedParents.clear();
      this.adoptRanges(state, await this.ranges.findLiveByParents(state.boardId, [...parents]));
      for (const range of [...state.ranges.values()]) {
        if (range.deletedAt !== null || !parents.has(range.parentTopicId)) continue;
        const memberIds = normalizeRange(
          range.memberIds,
          await this.orderedChildren(state, range.parentTopicId),
        );
        if (memberIds.length === 0) {
          await this.deleteRange(state, range);
          continue;
        }
        if (sameMembers(memberIds, range.memberIds)) continue;
        range.setMembers(memberIds, state.now);
        state.changedRanges.set(range.id, range);
        this.reportNormalised(state, range.id);
      }
    }
  }

  private reportNormalised(state: BatchState, rangeId: string): void {
    const reported = state.resolutions.some(
      (r) => r.kind === 'RANGE_NORMALISED' && r.rangeId === rangeId,
    );
    if (!reported) state.resolutions.push({ kind: 'RANGE_NORMALISED', rangeId });
  }

  /**
   * Ids of the live ordinary children (summary topics excluded) of a live parent, in sibling order, as the batch sees
   * them. A missing or deleted parent has none.
   */
  private async orderedChildren(state: BatchState, parentId: string): Promise<string[]> {
    await this.load(state, [parentId]);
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

  /** Parents whose ranges must be re-normalised at the end of the batch. */
  private affect(state: BatchState, ...parentIds: (string | null)[]): void {
    for (const parentId of parentIds) if (parentId !== null) state.affectedParents.add(parentId);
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

  /** Counts a topic becoming live (add or restore) against the per-map limit. */
  private reserveLiveTopic(state: BatchState): void {
    if (state.liveCount + 1 > MAX_TOPICS_PER_MAP)
      throw new TopicLimitExceededException(MAX_TOPICS_PER_MAP);
    state.liveCount += 1;
  }

  private adjustLiveCount(state: BatchState, delta: number): void {
    state.liveCount += delta;
  }

  /** Adds topics of this map (deleted included) to the working set; never replaces in-batch states. */
  private async load(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.working.has(id));
    if (unknown.length === 0) return;
    this.adoptTopics(
      state,
      await this.topics.findByIds(state.boardId, unknown, { includeDeleted: true }),
    );
  }

  private adoptTopics(state: BatchState, topics: readonly Topic[]): void {
    for (const topic of topics) {
      if (state.working.has(topic.id)) continue;
      state.working.set(topic.id, topic);
      state.stored.set(topic.id, topic.toSnapshot());
    }
  }

  private async loadRelationships(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.relationships.has(id));
    if (unknown.length === 0) return;
    this.adoptRelationships(state, await this.relationships.findByIds(state.boardId, unknown));
  }

  private adoptRelationships(state: BatchState, relationships: readonly Relationship[]): void {
    for (const relationship of relationships) {
      if (state.relationships.has(relationship.id)) continue;
      state.relationships.set(relationship.id, relationship);
      state.storedRelationships.set(relationship.id, relationship.toSnapshot());
    }
  }

  private async loadRanges(state: BatchState, ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter((id) => !state.ranges.has(id));
    if (unknown.length === 0) return;
    this.adoptRanges(state, await this.ranges.findByIds(state.boardId, unknown));
  }

  private adoptRanges(state: BatchState, ranges: readonly TopicRange[]): void {
    for (const range of ranges) {
      if (state.ranges.has(range.id)) continue;
      state.ranges.set(range.id, range);
      state.storedRanges.set(range.id, range.toSnapshot());
    }
  }

  /** Authoritative states for every target whose expected version no longer matches, is missing or deleted. */
  private conflict(
    state: BatchState,
    operations: readonly MindMapOperation[],
    storedSettings: MindMapSettings,
    error:
      | TopicVersionConflictException
      | MindMapVersionConflictException
      | RelationshipVersionConflictException
      | RangeVersionConflictException
      | MissingTargetSignal,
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
      const stored = this.storedState(state, target.target, target.id);
      const deletedTarget = !target.restore && stored !== undefined && stored.deletedAt !== null;
      if (!stored || stored.version !== target.expectedVersion || deletedTarget)
        targets.set(target.id, target.target);
    }
    const conflicts: MindMapConflict[] = [...targets].map(([id, target]) =>
      this.conflictOf(state, target, id),
    );
    if (mapConflict) conflicts.push({ target: 'MAP', id: state.boardId, current: storedSettings });
    return new MindMapConflictException(conflicts);
  }

  private storedState(
    state: BatchState,
    target: ConflictTarget,
    id: string,
  ): { version: number; deletedAt: Date | null } | undefined {
    if (target === 'TOPIC') return state.stored.get(id);
    if (target === 'RELATIONSHIP') return state.storedRelationships.get(id);
    const range = state.storedRanges.get(id);
    return range?.kind === target ? range : undefined;
  }

  private conflictOf(state: BatchState, target: ConflictTarget, id: string): MindMapConflict {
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
}
