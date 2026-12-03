import {
  type CommittedMindMapOperation,
  emptyTopicContent,
  type MindMapBoundary,
  type MindMapChangesResponse,
  type MindMapConflict,
  type MindMapOperation,
  type MindMapOperationRequest,
  type MindMapOperationResult,
  type MindMapRelationship,
  type MindMapSettings,
  type MindMapSnapshot,
  type MindMapSummary,
  type MindMapTopic,
  type TopicResolution,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { vi } from 'vitest';

import { newcomersAmong, normalizeRange, orderedChildren, sameIds } from '../model/structure';
import { contentChanges, sameValue } from '../model/topic-content';
import { BOARD, snapshot, USER } from '../test-fixtures';

const OTHER_USER = '5e4d3c2b-1a09-4f8e-9d7c-6b5a4f3e2d1c';
const AT = '2026-12-02T11:00:00.000Z';

type Range = MindMapBoundary | MindMapSummary;

const rejected = (
  status: number,
  code: ConstructorParameters<typeof ApiError>[1],
  reason: string,
  message: string,
) => new ApiError(status, code, message, [], undefined, reason, {});

/**
 * In-memory mind map API for sync tests, following the server rules: expected versions, idempotent operation ids,
 * subtree deletion (taking the relationships touching it and the summaries of deleted summary topics), re-attaching to
 * the nearest live ancestor, relationships dropped when an endpoint is deleted, ranges normalised at the end of the
 * batch. Fails the test for batches the client must never send: an ADD whose parent is unknown (adds go
 * parent-first), or a summary topic added, deleted or restored in the batch that adds, deletes or restores its summary
 * (ruling S2). `latencyMs` delays responses (fake timers); `failures` rejects the next calls.
 */
export class FakeMindMapServer {
  revision = 1;
  readonly topics = new Map<string, MindMapTopic>();
  readonly relationships = new Map<string, MindMapRelationship>();
  readonly boundaries = new Map<string, MindMapBoundary>();
  readonly summaries = new Map<string, MindMapSummary>();
  settings: MindMapSettings;
  readonly journal: CommittedMindMapOperation[] = [];
  readonly sent: MindMapOperationRequest[] = [];
  latencyMs = 0;
  /** Maximum live topics (422 TOPIC_LIMIT_EXCEEDED beyond it). */
  topicLimit = Number.POSITIVE_INFINITY;
  /** Maximum live relationships (422 RELATIONSHIP_LIMIT_EXCEEDED beyond it). */
  relationshipLimit = Number.POSITIVE_INFINITY;
  /** A title the server rejects (400 VALIDATION_FAILED). */
  rejectTitle: string | null = null;
  /** An image asset the server refuses (422 ASSET_NOT_USABLE). */
  rejectAsset: string | null = null;
  readonly failures: unknown[] = [];
  private readonly done = new Map<string, MindMapOperationResult>();

  constructor(initial: MindMapSnapshot = snapshot()) {
    for (const topic of initial.topics) this.topics.set(topic.id, topic);
    for (const r of initial.relationships) this.relationships.set(r.id, r);
    for (const b of initial.boundaries) this.boundaries.set(b.id, b);
    for (const s of initial.summaries) this.summaries.set(s.id, s);
    this.settings = initial.settings;
    this.revision = Number(initial.revision);
  }

  snapshot(): MindMapSnapshot {
    const live = <T extends { deletedAt: string | null }>(map: Map<string, T>) =>
      [...map.values()].filter((item) => item.deletedAt === null);
    return {
      boardId: BOARD,
      revision: String(this.revision),
      settings: this.settings,
      topics: live(this.topics),
      relationships: live(this.relationships),
      boundaries: live(this.boundaries),
      summaries: live(this.summaries),
    };
  }

  readonly apply = vi.fn(
    async (batch: MindMapOperationRequest): Promise<MindMapOperationResult> => {
      this.sent.push(structuredClone(batch));
      if (this.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
      if (this.failures.length > 0) throw this.failures.shift();
      const done = this.done.get(batch.operationId);
      if (done) return { ...done, duplicate: true };
      const result = this.commit(batch, USER);
      this.done.set(batch.operationId, result);
      return result;
    },
  );

  readonly changes = vi.fn(
    (boardId: string, afterRevision: string): Promise<MindMapChangesResponse> =>
      Promise.resolve({
        boardId,
        revision: String(this.revision),
        operations: this.journal.filter((op) => Number(op.revision) > Number(afterRevision)),
        hasMore: false,
      }),
  );

  /** A batch committed by another user. */
  commitOther(operations: MindMapOperationRequest['operations']): MindMapOperationResult {
    return this.commit(
      {
        operationId: crypto.randomUUID(),
        boardId: BOARD,
        clientId: 'other-tab',
        baseRevision: String(this.revision),
        operations,
      },
      OTHER_USER,
    );
  }

  /** Fails the test for summary topic operations sent with an add, delete or restore of their summary (S2). */
  private checkSummaryRule(operations: readonly MindMapOperation[]): void {
    const summaryTopics = new Map<string, string>();
    for (const op of operations) {
      if (op.type === 'ADD_SUMMARY') summaryTopics.set(op.payload.topicId, op.summaryId);
      if (op.type === 'DELETE_SUMMARY' || op.type === 'RESTORE_SUMMARY') {
        const topicId = this.summaries.get(op.summaryId)?.topicId;
        if (topicId) summaryTopics.set(topicId, op.summaryId);
      }
    }
    for (const op of operations) {
      if (op.type !== 'ADD_TOPIC' && op.type !== 'DELETE_TOPIC' && op.type !== 'RESTORE_TOPIC')
        continue;
      if (summaryTopics.has(op.topicId))
        throw new Error(`Test server: ${op.type} of a summary topic with its summary (S2)`);
    }
  }

  private commit(batch: MindMapOperationRequest, actor: string): MindMapOperationResult {
    this.checkSummaryRule(batch.operations);
    const working = new Map(this.topics);
    const relationships = new Map(this.relationships);
    const ranges = new Map<string, Range>([...this.boundaries, ...this.summaries]);
    const changed = new Map<string, MindMapTopic>();
    const changedRelationships = new Map<string, MindMapRelationship>();
    const changedRanges = new Map<string, Range>();
    const resolutions: TopicResolution[] = [];
    const conflicts: MindMapConflict[] = [];
    const affected = new Set<string>();
    let settings: MindMapSettings | null = null;
    const put = (topic: MindMapTopic) => {
      working.set(topic.id, topic);
      changed.set(topic.id, topic);
    };
    const bump = (topic: MindMapTopic, changes: Partial<MindMapTopic>) =>
      put({ ...topic, ...changes, version: topic.version + 1, updatedBy: actor, updatedAt: AT });
    const putRelationship = (r: MindMapRelationship, changes: Partial<MindMapRelationship>) => {
      const next = { ...r, ...changes, version: r.version + 1, updatedAt: AT };
      relationships.set(r.id, next);
      changedRelationships.set(r.id, next);
    };
    const putRange = (range: Range, changes: Partial<Range>, created = false) => {
      const next = {
        ...range,
        ...changes,
        version: created ? range.version : range.version + 1,
        updatedAt: AT,
      };
      ranges.set(range.id, next);
      changedRanges.set(range.id, next);
    };
    const live = (id: string) => working.get(id)?.deletedAt === null;
    /** A topic as it was live before the batch (the newcomers of the range rule, S12). */
    const liveBefore = (id: string) => {
      const before = this.topics.get(id);
      return before?.deletedAt === null ? before : undefined;
    };
    /** A range as it was before the batch (its former members: unwrap, S12c). */
    const rangeBefore = (id: string): Range | undefined =>
      this.boundaries.get(id) ?? this.summaries.get(id);
    const liveParent = (topicId: string, parentId: string): string => {
      let current = working.get(parentId);
      if (!current) throw new Error(`Test server: parent ${parentId} of ${topicId} is unknown`);
      while (current.deletedAt !== null) current = working.get(current.parentId!)!;
      if (current.id !== parentId)
        resolutions.push({ topicId, kind: 'REATTACHED', parentId: current.id });
      return current.id;
    };
    const children = (parentId: string) =>
      orderedChildren(
        Object.fromEntries([...working].filter(([, topic]) => topic.deletedAt === null)),
        parentId,
      );
    /** The members normalised against the parent's children; 422 RANGE_INVALID when none is left. */
    const members = (id: string, parentId: string, requested: readonly string[]) => {
      const normalised = normalizeRange(requested, children(parentId));
      if (normalised.length === 0)
        throw rejected(422, 'VALIDATION_FAILED', 'RANGE_INVALID', 'No members left');
      if (!sameIds(normalised, requested))
        resolutions.push({ kind: 'RANGE_NORMALISED', rangeId: id });
      return normalised;
    };
    const deleteSubtree = (topic: MindMapTopic) => {
      const doomed = [topic.id];
      for (let i = 0; i < doomed.length; i++) {
        for (const t of working.values())
          if (t.parentId === doomed[i] && t.deletedAt === null) doomed.push(t.id);
      }
      for (const id of doomed) {
        const deleted = working.get(id)!;
        if (deleted.parentId !== null) affected.add(deleted.parentId);
        affected.add(id);
        bump(deleted, { deletedAt: AT });
      }
      const gone = new Set(doomed);
      for (const r of relationships.values())
        if (r.deletedAt === null && (gone.has(r.fromTopicId) || gone.has(r.toTopicId)))
          putRelationship(r, { deletedAt: AT });
      for (const id of doomed) {
        const summaryId = working.get(id)!.summaryId;
        const summary = summaryId ? ranges.get(summaryId) : undefined;
        if (summary?.deletedAt === null) putRange(summary, { deletedAt: AT });
      }
    };
    const deleteRange = (range: Range) => {
      putRange(range, { deletedAt: AT });
      if ('topicId' in range && live(range.topicId)) deleteSubtree(working.get(range.topicId)!);
    };
    const conflict = (target: 'RELATIONSHIP' | 'BOUNDARY' | 'SUMMARY', id: string) => {
      const current =
        target === 'RELATIONSHIP'
          ? this.relationships.get(id)
          : target === 'BOUNDARY'
            ? this.boundaries.get(id)
            : this.summaries.get(id);
      conflicts.push({ target, id, current: current ?? null } as MindMapConflict);
    };

    for (const op of batch.operations) {
      if (op.type === 'UPDATE_MAP') {
        if (op.expectedVersion !== this.settings.version)
          conflicts.push({ target: 'MAP', id: BOARD, current: this.settings });
        else if (
          (Object.keys(op.payload.changes) as (keyof typeof op.payload.changes)[]).some(
            (key) => op.payload.changes[key] !== this.settings[key],
          )
        )
          settings = {
            ...this.settings,
            ...op.payload.changes,
            version: this.settings.version + 1,
          };
        continue;
      }
      if ('relationshipId' in op) {
        if (op.type === 'ADD_RELATIONSHIP') {
          if (relationships.has(op.relationshipId))
            throw rejected(409, 'CONFLICT', 'RELATIONSHIP_EXISTS', 'Relationship exists');
          const { fromTopicId, toTopicId } = op.payload;
          if (!working.has(fromTopicId) || !working.has(toTopicId))
            throw new Error('Test server: relationship endpoint is unknown');
          if (!live(fromTopicId) || !live(toTopicId)) {
            resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId: op.relationshipId });
            continue;
          }
          const created: MindMapRelationship = {
            id: op.relationshipId,
            boardId: BOARD,
            ...op.payload,
            version: 1,
            createdAt: AT,
            updatedAt: AT,
            deletedAt: null,
          };
          relationships.set(created.id, created);
          changedRelationships.set(created.id, created);
          continue;
        }
        const r = relationships.get(op.relationshipId);
        const restoring = op.type === 'RESTORE_RELATIONSHIP';
        if (!r || r.version !== op.expectedVersion || (r.deletedAt === null) === restoring) {
          conflict('RELATIONSHIP', op.relationshipId);
          continue;
        }
        if (op.type === 'UPDATE_RELATIONSHIP') {
          const changes = op.payload.changes;
          const fields = Object.keys(changes) as (keyof typeof changes)[];
          if (fields.some((field) => !sameValue(r[field], changes[field])))
            putRelationship(r, changes);
        } else if (op.type === 'DELETE_RELATIONSHIP') {
          putRelationship(r, { deletedAt: AT });
        } else if (!live(r.fromTopicId) || !live(r.toTopicId)) {
          resolutions.push({ kind: 'RELATIONSHIP_DROPPED', relationshipId: r.id });
        } else {
          putRelationship(r, { deletedAt: null });
        }
        continue;
      }
      if ('boundaryId' in op || 'summaryId' in op) {
        const target = 'boundaryId' in op ? 'BOUNDARY' : 'SUMMARY';
        const id = 'boundaryId' in op ? op.boundaryId : op.summaryId;
        if (op.type === 'ADD_BOUNDARY' || op.type === 'ADD_SUMMARY') {
          if (ranges.has(id)) throw rejected(409, 'CONFLICT', 'RANGE_EXISTS', 'Range exists');
          const { parentTopicId } = op.payload;
          const common = {
            id,
            boardId: BOARD,
            parentTopicId,
            memberIds: members(id, parentTopicId, op.payload.memberIds),
            version: 1,
            createdAt: AT,
            updatedAt: AT,
            deletedAt: null,
          };
          affected.add(parentTopicId);
          if (op.type === 'ADD_BOUNDARY') {
            putRange({ ...common, title: op.payload.title }, {}, true);
            continue;
          }
          const { topicId, title } = op.payload;
          if (working.has(topicId)) throw rejected(409, 'CONFLICT', 'TOPIC_EXISTS', 'Topic exists');
          putRange({ ...common, topicId }, {}, true);
          const first = working.get(common.memberIds[0]!)!;
          put({
            id: topicId,
            boardId: BOARD,
            parentId: parentTopicId,
            orderKey: 'a0',
            side: parentTopicId === BOARD ? (first.side ?? 'RIGHT') : null,
            title,
            ...emptyTopicContent(),
            summaryId: id,
            version: 1,
            createdBy: actor,
            updatedBy: actor,
            createdAt: AT,
            updatedAt: AT,
            deletedAt: null,
          });
          continue;
        }
        const range = ranges.get(id);
        const restoring = op.type === 'RESTORE_BOUNDARY' || op.type === 'RESTORE_SUMMARY';
        if (
          !range ||
          range.version !== op.expectedVersion ||
          (range.deletedAt === null) === restoring
        ) {
          conflict(target, id);
          continue;
        }
        if (op.type === 'UPDATE_BOUNDARY' || op.type === 'UPDATE_SUMMARY') {
          const changes: { title?: string; memberIds?: string[] } = { ...op.payload.changes };
          if (changes.memberIds)
            changes.memberIds = members(id, range.parentTopicId, changes.memberIds);
          const title =
            'title' in range && changes.title !== undefined && changes.title !== range.title;
          const moved = !!changes.memberIds && !sameIds(changes.memberIds, range.memberIds);
          if (title || moved) putRange(range, changes);
        } else if (op.type === 'DELETE_BOUNDARY' || op.type === 'DELETE_SUMMARY') {
          deleteRange(range);
        } else if (!live(range.parentTopicId)) {
          // Restoring under a deleted parent restores nothing: reported unchanged, as the server does.
          changedRanges.set(range.id, range);
          const topic = 'topicId' in range ? working.get(range.topicId) : undefined;
          if (topic) changed.set(topic.id, topic);
          resolutions.push({ kind: 'RANGE_NORMALISED', rangeId: range.id });
        } else {
          putRange(range, { deletedAt: null });
          affected.add(range.parentTopicId);
          if ('topicId' in range) {
            const topic = working.get(range.topicId);
            if (topic && topic.deletedAt !== null) bump(topic, { deletedAt: null });
          }
        }
        continue;
      }

      const title =
        op.type === 'ADD_TOPIC'
          ? op.payload.title
          : op.type === 'UPDATE_TOPIC'
            ? op.payload.changes.title
            : undefined;
      if (title !== undefined && title === this.rejectTitle)
        throw new ApiError(400, 'VALIDATION_FAILED', 'Invalid title', [], undefined, undefined, {});
      if (
        op.type === 'UPDATE_TOPIC' &&
        this.rejectAsset !== null &&
        op.payload.changes.image?.assetId === this.rejectAsset &&
        // Ruling P9: an asset a live topic of this map already references stays usable on it.
        ![...working.values()].some(
          (t) => t.deletedAt === null && t.image?.assetId === this.rejectAsset,
        )
      )
        throw new ApiError(
          422,
          'VALIDATION_FAILED',
          'The image is not available on this mind map',
          [],
          undefined,
          'ASSET_NOT_USABLE',
          {},
        );
      if (op.type === 'ADD_TOPIC') {
        if (working.has(op.topicId))
          throw new ApiError(409, 'CONFLICT', 'Topic exists', [], undefined, 'TOPIC_EXISTS', {});
        const { parentId, orderKey, side, title } = op.payload;
        const parent = liveParent(op.topicId, parentId!);
        put({
          id: op.topicId,
          boardId: BOARD,
          parentId: parent,
          orderKey,
          side,
          title,
          ...emptyTopicContent(),
          version: 1,
          createdBy: actor,
          updatedBy: actor,
          createdAt: AT,
          updatedAt: AT,
          deletedAt: null,
        });
        affected.add(parent);
        continue;
      }
      const topic = working.get(op.topicId);
      if (
        !topic ||
        topic.version !== op.expectedVersion ||
        (topic.deletedAt !== null && op.type !== 'RESTORE_TOPIC')
      ) {
        conflicts.push({
          target: 'TOPIC',
          id: op.topicId,
          current: this.topics.get(op.topicId) ?? null,
        });
        continue;
      }
      switch (op.type) {
        case 'UPDATE_TOPIC':
          if (Object.keys(contentChanges(topic, { ...topic, ...op.payload.changes })).length > 0)
            bump(topic, op.payload.changes);
          break;
        case 'MOVE_TOPIC': {
          if (topic.parentId !== null) affected.add(topic.parentId);
          if (op.payload.parentId === null) {
            bump(topic, { ...op.payload, side: null });
            break;
          }
          const parentId = liveParent(topic.id, op.payload.parentId);
          bump(topic, { ...op.payload, parentId, floatingPosition: null });
          affected.add(parentId);
          break;
        }
        case 'RESTORE_TOPIC': {
          const summary = topic.summaryId ? ranges.get(topic.summaryId) : undefined;
          if (summary) {
            // A summary topic is restored with its summary, never re-attached (ruling S4).
            if (!live(topic.parentId!)) {
              changed.set(topic.id, topic);
              changedRanges.set(summary.id, summary);
              resolutions.push({ kind: 'RANGE_NORMALISED', rangeId: summary.id });
              break;
            }
            bump(topic, { deletedAt: null });
            if (summary.deletedAt !== null) putRange(summary, { deletedAt: null });
            affected.add(topic.parentId!);
            break;
          }
          const parentId = topic.parentId === null ? null : liveParent(topic.id, topic.parentId);
          bump(topic, { deletedAt: null, parentId });
          if (parentId !== null) affected.add(parentId);
          break;
        }
        case 'DELETE_TOPIC':
          deleteSubtree(topic);
          break;
      }
    }
    if (conflicts.length > 0) {
      const body = {
        code: 'VERSION_CONFLICT',
        reason: 'MIND_MAP_VERSION_CONFLICT',
        message: 'Changed by someone else',
        conflicts,
      };
      throw new ApiError(409, 'VERSION_CONFLICT', body.message, [], undefined, body.reason, body);
    }

    // End of batch: ranges of affected parents keep their longest contiguous run (newcomers between members joining
    // first, S12), or are deleted.
    while (affected.size > 0) {
      const parents = new Set(affected);
      affected.clear();
      for (const range of [...ranges.values()]) {
        if (range.deletedAt !== null || !parents.has(range.parentTopicId)) continue;
        const siblings = live(range.parentTopicId) ? children(range.parentTopicId) : [];
        const memberIds = normalizeRange(
          range.memberIds,
          siblings,
          newcomersAmong(siblings, range.parentTopicId, (id) => liveBefore(id)),
          {
            parentOf: (id) => (live(id) ? working.get(id)!.parentId : undefined),
            parentBefore: (id) => liveBefore(id)?.parentId,
            membersBefore: rangeBefore(range.id)?.memberIds,
          },
        );
        if (memberIds.length === 0) deleteRange(range);
        else if (!sameIds(memberIds, range.memberIds)) {
          putRange(range, { memberIds });
          resolutions.push({ kind: 'RANGE_NORMALISED', rangeId: range.id });
        }
      }
    }

    const liveRelationships = [...relationships.values()].filter((r) => r.deletedAt === null);
    if (liveRelationships.length > this.relationshipLimit)
      throw rejected(422, 'VALIDATION_FAILED', 'RELATIONSHIP_LIMIT_EXCEEDED', 'Too many');
    const liveCount = [...working.values()].filter((t) => t.deletedAt === null).length;
    if (liveCount > this.topicLimit)
      throw new ApiError(
        422,
        'VALIDATION_FAILED',
        'Too many topics',
        [],
        undefined,
        'TOPIC_LIMIT_EXCEEDED',
        {},
      );
    for (const topic of changed.values()) this.topics.set(topic.id, topic);
    for (const r of changedRelationships.values()) this.relationships.set(r.id, r);
    for (const range of changedRanges.values()) {
      if ('topicId' in range) this.summaries.set(range.id, range);
      else this.boundaries.set(range.id, range);
    }
    if (settings) this.settings = settings;
    this.revision += 1;
    const result = {
      topics: [...changed.values()],
      relationships: [...changedRelationships.values()],
      boundaries: [...changedRanges.values()].filter(
        (r): r is MindMapBoundary => !('topicId' in r),
      ),
      summaries: [...changedRanges.values()].filter((r): r is MindMapSummary => 'topicId' in r),
      settings,
    };
    this.journal.push({
      operationId: batch.operationId,
      revision: String(this.revision),
      actorId: actor,
      clientId: batch.clientId,
      operations: batch.operations,
      ...result,
      createdAt: AT,
    });
    return {
      operationId: batch.operationId,
      revision: String(this.revision),
      ...result,
      resolutions,
      duplicate: false,
    };
  }
}
