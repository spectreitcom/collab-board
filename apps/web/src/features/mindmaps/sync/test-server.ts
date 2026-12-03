import {
  type CommittedMindMapOperation,
  emptyTopicContent,
  type MindMapChangesResponse,
  type MindMapConflict,
  type MindMapOperationRequest,
  type MindMapOperationResult,
  type MindMapSettings,
  type MindMapSnapshot,
  type MindMapTopic,
  type TopicResolution,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { vi } from 'vitest';

import { BOARD, snapshot, USER } from '../test-fixtures';
import { contentChanges } from '../model/topic-content';

const OTHER_USER = '5e4d3c2b-1a09-4f8e-9d7c-6b5a4f3e2d1c';
const AT = '2026-12-02T11:00:00.000Z';

/**
 * In-memory mind map API for sync tests, following the server rules: expected versions, idempotent operation ids,
 * subtree deletion, re-attaching to the nearest live ancestor. An ADD whose parent is unknown fails the test (adds
 * must be sent parent-first). `latencyMs` delays responses (fake timers); `failures` rejects the next calls.
 */
export class FakeMindMapServer {
  revision = 1;
  readonly topics = new Map<string, MindMapTopic>();
  settings: MindMapSettings;
  readonly journal: CommittedMindMapOperation[] = [];
  readonly sent: MindMapOperationRequest[] = [];
  latencyMs = 0;
  /** Maximum live topics (422 TOPIC_LIMIT_EXCEEDED beyond it). */
  topicLimit = Number.POSITIVE_INFINITY;
  /** A title the server rejects (400 VALIDATION_FAILED). */
  rejectTitle: string | null = null;
  /** An image asset the server refuses (422 ASSET_NOT_USABLE). */
  rejectAsset: string | null = null;
  readonly failures: unknown[] = [];
  private readonly done = new Map<string, MindMapOperationResult>();

  constructor(initial: MindMapSnapshot = snapshot()) {
    for (const topic of initial.topics) this.topics.set(topic.id, topic);
    this.settings = initial.settings;
    this.revision = Number(initial.revision);
  }

  snapshot(): MindMapSnapshot {
    return {
      boardId: BOARD,
      revision: String(this.revision),
      settings: this.settings,
      topics: [...this.topics.values()].filter((t) => t.deletedAt === null),
      relationships: [],
      boundaries: [],
      summaries: [],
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

  private commit(batch: MindMapOperationRequest, actor: string): MindMapOperationResult {
    const working = new Map(this.topics);
    const changed = new Map<string, MindMapTopic>();
    const resolutions: TopicResolution[] = [];
    const conflicts: MindMapConflict[] = [];
    let settings: MindMapSettings | null = null;
    const put = (topic: MindMapTopic) => {
      working.set(topic.id, topic);
      changed.set(topic.id, topic);
    };
    const bump = (topic: MindMapTopic, changes: Partial<MindMapTopic>) =>
      put({ ...topic, ...changes, version: topic.version + 1, updatedBy: actor, updatedAt: AT });
    const liveParent = (topicId: string, parentId: string): string => {
      let current = working.get(parentId);
      if (!current) throw new Error(`Test server: parent ${parentId} of ${topicId} is unknown`);
      while (current.deletedAt !== null) current = working.get(current.parentId!)!;
      if (current.id !== parentId)
        resolutions.push({ topicId, kind: 'REATTACHED', parentId: current.id });
      return current.id;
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
        op.payload.changes.image?.assetId === this.rejectAsset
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
      if (!('topicId' in op)) throw new Error(`Test server: ${op.type} is not supported`);
      if (op.type === 'ADD_TOPIC') {
        if (working.has(op.topicId))
          throw new ApiError(409, 'CONFLICT', 'Topic exists', [], undefined, 'TOPIC_EXISTS', {});
        const { parentId, orderKey, side, title } = op.payload;
        put({
          id: op.topicId,
          boardId: BOARD,
          parentId: liveParent(op.topicId, parentId!),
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
        case 'MOVE_TOPIC':
          bump(topic, { ...op.payload, parentId: liveParent(topic.id, op.payload.parentId!) });
          break;
        case 'RESTORE_TOPIC':
          bump(topic, { deletedAt: null, parentId: liveParent(topic.id, topic.parentId!) });
          break;
        case 'DELETE_TOPIC': {
          const doomed = [topic.id];
          for (let i = 0; i < doomed.length; i++) {
            for (const t of working.values())
              if (t.parentId === doomed[i] && t.deletedAt === null) doomed.push(t.id);
          }
          for (const id of doomed) bump(working.get(id)!, { deletedAt: AT });
          break;
        }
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

    const live = [...working.values()].filter((t) => t.deletedAt === null).length;
    if (live > this.topicLimit)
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
    if (settings) this.settings = settings;
    this.revision += 1;
    const topics = [...changed.values()];
    this.journal.push({
      operationId: batch.operationId,
      revision: String(this.revision),
      actorId: actor,
      clientId: batch.clientId,
      operations: batch.operations,
      topics,
      relationships: [],
      boundaries: [],
      summaries: [],
      settings,
      createdAt: AT,
    });
    return {
      operationId: batch.operationId,
      revision: String(this.revision),
      topics,
      relationships: [],
      boundaries: [],
      summaries: [],
      settings,
      resolutions,
      duplicate: false,
    };
  }
}
