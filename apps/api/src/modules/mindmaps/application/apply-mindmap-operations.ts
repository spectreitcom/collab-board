import type {
  CommittedMindMapOperation,
  MindMapOperation,
  MindMapOperationRequest,
  MindMapOperationResult,
  MindMapSettings,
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
  BatchBoardMismatchException,
  MIND_MAP_JOURNAL,
  MIND_MAP_REPOSITORY,
  type MindMap,
  type MindMapJournal,
  type MindMapJournalResult,
  type MindMapRepository,
  MindMapOperationIdReusedException,
  MindMapVersionConflictException,
  RANGE_REPOSITORY,
  RELATIONSHIP_REPOSITORY,
  type RelationshipRepository,
  type TopicRangeRepository,
  TOPIC_REPOSITORY,
  type TopicRepository,
} from '../domain';
import { batchConflict, isBatchConflictError } from './batch-conflicts';
import { BatchLoader } from './batch-loader';
import { type BatchState, newBatchState } from './batch-state';
import { MindMapOperationsAppliedEvent } from './events';
import { MindMapAccess } from './mindmap-access';
import { RangeOperations } from './range-operations';
import { RelationshipOperations } from './relationship-operations';
import { TopicOperations } from './topic-operations';
import {
  journalSettingsToView,
  journalStructureToViews,
  journalTopicsToViews,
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

/**
 * ApplyMindMapOperationsCommand (mirrors ApplyBoardOperationsCommand). In one short transaction: lock the map row
 * (serializes commits per board), return the stored result for an already committed `operationId` (idempotency),
 * apply the operations in order against an in-memory working set (later operations see earlier ones), persist the
 * topics, structure and settings, advance the revision and journal the batch. The operations themselves live in
 * `TopicOperations`, `RelationshipOperations` and `RangeOperations`; conflicts are built by `batchConflict`.
 *
 * Concurrency rules: only a stale `expectedVersion` (or a target that is missing or deleted) rejects the batch, with
 * the authoritative states; adding or moving children never needs the parent's version. A parent deleted meanwhile
 * re-attaches the topic to its nearest live ancestor; a move that would create a cycle is skipped. Both are reported
 * in `resolutions`.
 *
 * Structure rules: deleting topics deletes the relationships touching them and the summary of a deleted summary topic
 * (restoring the summary topic restores the summary); a relationship added or restored without both endpoints is
 * skipped (`RELATIONSHIP_DROPPED`). At the end of the batch every live boundary/summary of a parent whose children were
 * added, moved, deleted or restored is normalised to the longest contiguous run of its members (`RANGE_NORMALISED`)
 * or, when none is left, deleted with its summary topic subtree.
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
    @Inject(ASSET_DIRECTORY) assets: AssetDirectory,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {
    this.loader = new BatchLoader(topics, relationships, ranges);
    this.relationshipOps = new RelationshipOperations(relationships, this.loader);
    this.topicOps = new TopicOperations(topics, assets, this.loader, this.relationshipOps);
    this.rangeOps = new RangeOperations(ranges, this.loader, this.topicOps);
  }

  private readonly loader: BatchLoader;
  private readonly topicOps: TopicOperations;
  private readonly relationshipOps: RelationshipOperations;
  private readonly rangeOps: RangeOperations;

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
    const state = newBatchState(boardId, map, actor, now);
    const storedSettings = toSettingsView(map);
    await this.loader.loadTopics(
      state,
      operations.flatMap((op) =>
        'topicId' in op ? [op.topicId] : op.type === 'ADD_SUMMARY' ? [op.payload.topicId] : [],
      ),
    );
    await this.loader.loadRelationships(
      state,
      operations.flatMap((op) => ('relationshipId' in op ? [op.relationshipId] : [])),
    );
    await this.loader.loadRanges(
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
      await this.rangeOps.normalise(state);
    } catch (error) {
      if (isBatchConflictError(error))
        throw batchConflict(state, operations, storedSettings, error);
      throw error;
    }
    return state;
  }

  private applyOne(state: BatchState, op: MindMapOperation): Promise<void> {
    switch (op.type) {
      case 'ADD_TOPIC':
      case 'UPDATE_TOPIC':
      case 'MOVE_TOPIC':
      case 'DELETE_TOPIC':
      case 'RESTORE_TOPIC':
        return this.topicOps.apply(state, op);
      case 'UPDATE_MAP': {
        if (op.expectedVersion !== state.map.version) throw new MindMapVersionConflictException();
        const { changes } = op.payload;
        // Same rule as UPDATE_TOPIC: unchanged values bump no version and report no settings.
        if (state.map.changes(changes)) {
          state.map.update(changes, op.expectedVersion, state.now);
          state.settingsChanged = true;
        }
        return Promise.resolve();
      }
      case 'ADD_RELATIONSHIP':
      case 'UPDATE_RELATIONSHIP':
      case 'DELETE_RELATIONSHIP':
      case 'RESTORE_RELATIONSHIP':
        return this.relationshipOps.apply(state, op);
      case 'ADD_BOUNDARY':
      case 'UPDATE_BOUNDARY':
      case 'DELETE_BOUNDARY':
      case 'RESTORE_BOUNDARY':
      case 'ADD_SUMMARY':
      case 'UPDATE_SUMMARY':
      case 'DELETE_SUMMARY':
      case 'RESTORE_SUMMARY':
        return this.rangeOps.apply(state, op);
    }
  }
}
