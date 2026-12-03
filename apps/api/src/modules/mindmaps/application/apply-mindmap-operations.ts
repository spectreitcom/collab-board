import {
  type CommittedMindMapOperation,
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
  MIND_MAP_JOURNAL,
  MIND_MAP_REPOSITORY,
  type MindMap,
  type MindMapJournal,
  type MindMapJournalResult,
  type MindMapRepository,
  MindMapOperationIdReusedException,
  MindMapVersionConflictException,
  RootTopicImmutableException,
  Topic,
  TopicAlreadyExistsException,
  TopicAssetNotUsableException,
  TopicLimitExceededException,
  TopicNotDeletedException,
  TopicNotFoundException,
  TopicParentRequiredException,
  type TopicProps,
  TOPIC_REPOSITORY,
  type TopicRepository,
  TopicTree,
  TopicVersionConflictException,
} from '../domain';
import { MindMapOperationsAppliedEvent } from './events';
import { MindMapAccess } from './mindmap-access';
import {
  journalSettingsToView,
  journalTopicsToViews,
  MindMapConflictException,
  toJournalTopic,
  toSettingsView,
  toTopicView,
} from './views';

export class ApplyMindMapOperationsCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly batch: MindMapOperationRequest,
  ) {}
}

/** Raised inside the batch for a target topic that does not exist on the map (reported with `current: null`). */
class MissingTopicSignal extends Error {
  constructor(readonly topicId: string) {
    super('missing topic');
  }
}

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
  /** Live topics on the map as the batch sees them (only maintained when the batch adds, deletes or restores). */
  liveCount: number;
  settingsChanged: boolean;
}

/**
 * ApplyMindMapOperationsCommand (mirrors ApplyBoardOperationsCommand). In one short transaction: lock the map row
 * (serializes commits per board), return the stored result for an already committed `operationId` (idempotency),
 * apply the operations in order against an in-memory working set (later operations see earlier ones), persist the
 * topics and settings, advance the revision and journal the batch.
 *
 * Concurrency rules: only a stale `expectedVersion` (or a target topic that is missing or deleted) rejects the batch,
 * with the authoritative states; adding or moving children never needs the parent's version. A parent deleted
 * meanwhile re-attaches the topic to its nearest live ancestor; a move that would create a cycle is skipped. Both are
 * reported in `resolutions`.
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
              settings: journalSettingsToView(existing.result.settings),
              relationships: [],
              boundaries: [],
              summaries: [],
              resolutions: existing.result.resolutions,
              duplicate: true,
            },
            operation: null,
          };
        }

        const state = await this.apply(boardId, map, batch.operations, actor, now);
        const changed = [...state.changed.values()];
        await this.topics.saveAll(changed);
        const revision = map.advanceRevision(now);
        await this.maps.save(map);

        const topics = changed.map(toTopicView);
        const journalTopics = changed.map((topic) => toJournalTopic(topic.toSnapshot()));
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
            relationships: [],
            boundaries: [],
            summaries: [],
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
            relationships: [],
            boundaries: [],
            summaries: [],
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
      liveCount: 0,
      settingsChanged: false,
    };
    const storedSettings = toSettingsView(map);
    const targets = operations.flatMap((op) => ('topicId' in op ? [op.topicId] : []));
    await this.load(state, targets);
    // Loaded before any effect so that deletions earlier in the batch free room for later adds.
    if (operations.some((op) => op.type !== 'UPDATE_TOPIC' && op.type !== 'UPDATE_MAP'))
      state.liveCount = await this.topics.countLive(boardId);

    try {
      for (const op of operations) await this.applyOne(state, op);
    } catch (error) {
      if (
        error instanceof TopicVersionConflictException ||
        error instanceof MindMapVersionConflictException ||
        error instanceof MissingTopicSignal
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
      case 'DELETE_TOPIC':
        return this.delete(state, op.topicId, op.expectedVersion);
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
      // Compile-time placeholder: relationships, boundaries and summaries are applied in MM3 Task 2.
      case 'ADD_RELATIONSHIP':
      case 'UPDATE_RELATIONSHIP':
      case 'DELETE_RELATIONSHIP':
      case 'RESTORE_RELATIONSHIP':
      case 'ADD_BOUNDARY':
      case 'UPDATE_BOUNDARY':
      case 'DELETE_BOUNDARY':
      case 'RESTORE_BOUNDARY':
      case 'ADD_SUMMARY':
      case 'UPDATE_SUMMARY':
      case 'DELETE_SUMMARY':
      case 'RESTORE_SUMMARY':
        throw new Error(`${op.type} is not implemented yet (MM3 Task 2)`);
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
    if (op.payload.parentId === null) throw new TopicParentRequiredException(topic.id);
    const chain = await this.chainOf(state, op.payload.parentId);
    this.assertChainHead(chain, op.payload.parentId);
    if (TopicTree.createsCycle(topic.id, chain)) {
      state.resolutions.push({
        topicId: topic.id,
        kind: 'MOVE_REJECTED',
        parentId: topic.parentId,
      });
      return;
    }
    const parent = TopicTree.resolveParent(op.payload.parentId, chain);
    if (parent.reattached) {
      state.resolutions.push({ topicId: topic.id, kind: 'REATTACHED', parentId: parent.parentId });
    }
    topic.move(
      {
        parentId: parent.parentId,
        orderKey: op.payload.orderKey,
        side: TopicTree.sideFor(parent.parentId === state.boardId, op.payload.side),
      },
      state.actor,
      state.now,
    );
    state.changed.set(topic.id, topic);
  }

  /**
   * Soft-deletes the topic and its whole live subtree with the same timestamp, including topics added or moved under
   * it earlier in the batch (`liveDescendantIds` stops at deleted topics, which were deleted with their subtree).
   */
  private async delete(state: BatchState, topicId: string, expectedVersion: number): Promise<void> {
    const topic = this.requireLive(state, topicId, expectedVersion);
    topic.delete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    this.adjustLiveCount(state, -1);

    const deleted = [topic.id];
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
      const queue = [...deleted];
      for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
        for (const child of liveChildren.get(id) ?? []) {
          if (child.deletedAt !== null) continue;
          child.delete(state.actor, state.now);
          state.changed.set(child.id, child);
          this.adjustLiveCount(state, -1);
          deleted.push(child.id);
          queue.push(child.id);
          // Topics moved here in this batch: their stored subtree is not loaded yet.
          if (!state.covered.has(child.id)) expand.push(child.id);
        }
      }
    }
  }

  private async restore(
    state: BatchState,
    topicId: string,
    expectedVersion: number,
  ): Promise<void> {
    const topic = state.working.get(topicId);
    if (!topic) throw new MissingTopicSignal(topicId);
    topic.requireVersion(expectedVersion);
    if (topic.deletedAt === null) throw new TopicNotDeletedException(topic.id);
    this.reserveLiveTopic(state);
    topic.undelete(state.actor, state.now);
    state.changed.set(topic.id, topic);
    if (topic.parentId === null) return;
    const chain = await this.chainOf(state, topic.parentId);
    this.assertChainHead(chain, topic.parentId);
    const parent = TopicTree.resolveParent(topic.parentId, chain);
    if (!parent.reattached) return;
    state.resolutions.push({ topicId: topic.id, kind: 'REATTACHED', parentId: parent.parentId });
    topic.move(
      {
        parentId: parent.parentId,
        orderKey: topic.orderKey,
        side: TopicTree.sideFor(parent.parentId === state.boardId, topic.side),
      },
      state.actor,
      state.now,
    );
  }

  /**
   * Target of UPDATE / MOVE / DELETE: must exist and be at `expectedVersion`. A deleted topic is reported like a
   * stale version, with its current (deleted) state — as canvas does for `ElementDeletedException`.
   */
  private requireLive(state: BatchState, topicId: string, expectedVersion: number): Topic {
    const topic = state.working.get(topicId);
    if (!topic) throw new MissingTopicSignal(topicId);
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
    const chain = await this.chainOf(state, parentId);
    this.assertChainHead(chain, parentId);
    const parent = TopicTree.resolveParent(parentId, chain);
    if (parent.reattached) {
      state.resolutions.push({ topicId, kind: 'REATTACHED', parentId: parent.parentId });
    }
    return parent;
  }

  /** `TopicTree.resolveParent` trusts the chain: it must start at the requested parent and reach a live topic. */
  private assertChainHead(chain: AncestorChain, parentId: string): void {
    if (chain[0]?.id !== parentId || !chain.some((entry) => entry.deletedAt === null))
      throw new TopicNotFoundException(parentId);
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
    for (const topic of await this.topics.findByIds(state.boardId, unknown, {
      includeDeleted: true,
    })) {
      if (state.working.has(topic.id)) continue;
      state.working.set(topic.id, topic);
      state.stored.set(topic.id, topic.toSnapshot());
    }
  }

  /** Authoritative states for every target whose expected version no longer matches, is missing or deleted. */
  private conflict(
    state: BatchState,
    operations: readonly MindMapOperation[],
    storedSettings: MindMapSettings,
    error: TopicVersionConflictException | MindMapVersionConflictException | MissingTopicSignal,
  ): MindMapConflictException {
    const added = new Set(
      operations.flatMap((op) => (op.type === 'ADD_TOPIC' ? [op.topicId] : [])),
    );
    const topicIds = new Set<string>();
    let mapConflict = error instanceof MindMapVersionConflictException;
    if (!(error instanceof MindMapVersionConflictException)) topicIds.add(error.topicId);
    for (const op of operations) {
      if (op.type === 'ADD_TOPIC') continue;
      if (op.type === 'UPDATE_MAP') {
        if (op.expectedVersion !== storedSettings.version) mapConflict = true;
        continue;
      }
      if (!('topicId' in op)) continue; // structure operations: MM3 Task 2
      if (added.has(op.topicId)) continue;
      const stored = state.stored.get(op.topicId);
      const deletedTarget =
        op.type !== 'RESTORE_TOPIC' && stored !== undefined && stored.deletedAt !== null;
      if (!stored || stored.version !== op.expectedVersion || deletedTarget)
        topicIds.add(op.topicId);
    }
    const conflicts: MindMapConflict[] = [...topicIds].map((id) => {
      const stored = state.stored.get(id);
      return { target: 'TOPIC', id, current: stored ? toTopicView(Topic.restore(stored)) : null };
    });
    if (mapConflict) conflicts.push({ target: 'MAP', id: state.boardId, current: storedSettings });
    return new MindMapConflictException(conflicts);
  }
}
