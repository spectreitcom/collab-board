import type {
  MindMapBoundary,
  MindMapOperation,
  MindMapSummary,
  MindMapTopic,
} from '@board/contracts';

import {
  type MindMapStructure,
  newcomersAmong,
  normalizeRange,
  orderedChildren,
  type StructureKind,
} from '../model/structure';
import type { ConfirmedState } from './confirmed-state';
import { diffBoundary, diffRelationship, diffSummary } from './structure-diff';
import { diffTopic, type TopicDiff } from './topic-diff';

/*
 * Builds the next operation batch from the local changes (dirty ids) and the confirmed server state, in the order the
 * server needs:
 *   1. topic adds and restores, parent-first (a new floating topic: its ADD_TOPIC under the root, then the MOVE_TOPIC
 *      detaching it);
 *   2. range adds and restores (summaries before boundaries); a range added over a parent whose children move in this
 *      batch waits for the next one (the server normalises it on add, before the moves);
 *   3. relationship adds and restores;
 *   4. updates: topics (moves included), ranges, relationships;
 *   5. deletes: relationships, then ranges, then topics (topmost only).
 * What the server does on its own is not sent (its result brings the states): deleting a topic deletes its subtree,
 * the relationships touching it and the summaries of deleted summary topics; deleting a summary deletes its summary
 * topic subtree, restoring one restores the summary topic; ranges of parents whose children change are normalised.
 * Ruling S2: a summary topic is never added, deleted or restored in the batch that adds, deletes or restores its
 * summary (`ADD_SUMMARY` creates it); its descendants follow in the next batch.
 */

export type DirtyStructure = { [K in StructureKind]: Set<string> };

export interface BatchBuilderInput {
  /** Local editor state. */
  topics: Readonly<Record<string, MindMapTopic>>;
  structure: MindMapStructure;
  server: ConfirmedState;
  /** Dirty ids: the builder removes those it sends completely or that need nothing. */
  dirty: Set<string>;
  structureDirty: DirtyStructure;
  /** Expected versions (adopted states keep the version the user edited). */
  expectedVersion(id: string, confirmed: number): number;
  expectedStructureVersion(kind: StructureKind, id: string, confirmed: number): number;
  /** An object needs nothing (any longer). */
  settled(id: string): void;
  settledStructure(kind: StructureKind, id: string): void;
  limit: number;
}

interface Candidate {
  diff: TopicDiff;
  /** Clears the dirty mark (the operation was sent completely). */
  done: () => void;
}

const isLifecycle = (op: MindMapOperation, kind: 'ADD' | 'RESTORE' | 'DELETE') =>
  op.type.startsWith(`${kind}_`);
const isUpdate = (op: MindMapOperation) => op.type.startsWith('UPDATE_');

export function buildBatch(input: BatchBuilderInput): MindMapOperation[] {
  const { topics: current, structure, server, dirty, structureDirty } = input;
  const groups = {
    topicAdds: [] as Candidate[],
    rangeAdds: [] as Candidate[],
    relationshipAdds: [] as Candidate[],
    topicUpdates: [] as Candidate[],
    rangeUpdates: [] as Candidate[],
    relationshipUpdates: [] as Candidate[],
    relationshipDeletes: [] as Candidate[],
    rangeDeletes: [] as Candidate[],
    topicDeletes: [] as Candidate[],
  };

  // Topics locally removed that are live on the server: their deletion is sent (or implied by an ancestor's).
  const removed = new Set([...dirty].filter((id) => !current[id] && server.get(id)));
  /**
   * The members the server will leave a confirmed range with after the local topic changes (empty: deleted), by the
   * server's rule: children that were not its children on the server are newcomers (S12).
   */
  const predictedMembers = (range: MindMapSummary | MindMapBoundary): string[] => {
    if (!current[range.parentTopicId]) return [];
    const children = orderedChildren(current, range.parentTopicId);
    return normalizeRange(
      range.memberIds,
      children,
      newcomersAmong(children, range.parentTopicId, (id) => server.get(id)),
      { parentOf: (id) => current[id]?.parentId, parentBefore: (id) => server.get(id)?.parentId },
    );
  };

  // Summaries first: their lifecycle decides what is sent for their summary topics (S2).
  /** Summary topics not sent as topic operations, with whether their summary is added or restored (created). */
  const ownedTopics = new Map<string, 'created' | 'deleted'>();
  const rangeCandidate = (kind: 'boundaries' | 'summaries', id: string) => {
    const confirmed = server.structure[kind].get(id);
    const base = confirmed && {
      ...confirmed,
      version: input.expectedStructureVersion(kind, id, confirmed.version),
    };
    const local = structure[kind][id];
    const done = () => structureDirty[kind].delete(id);
    const skip = () => {
      done();
      input.settledStructure(kind, id);
    };
    if (base && !local && predictedMembers(base).length === 0) {
      // Deleted by the server's normalisation (members or parent gone), with its summary topic subtree.
      if (kind === 'summaries') ownedTopics.set((base as MindMapSummary).topicId, 'deleted');
      skip();
      return;
    }
    // Members the server will drop itself are not sent (`predictedMembers` of the confirmed state).
    const expected = base && local ? { ...base, memberIds: predictedMembers(base) } : base;
    const diff =
      kind === 'summaries'
        ? diffSummary(
            expected as MindMapSummary | undefined,
            local as MindMapSummary | undefined,
            server.structure.summaries.tombstone(id),
            current[(local as MindMapSummary | undefined)?.topicId ?? '']?.title ?? '',
          )
        : diffBoundary(
            expected as MindMapBoundary | undefined,
            local as MindMapBoundary | undefined,
            server.structure.boundaries.tombstone(id),
          );
    if (!diff) {
      skip();
      return;
    }
    const { operation } = diff;
    if (kind === 'summaries' && !isUpdate(operation)) {
      const summary = (local ?? base ?? server.structure.summaries.tombstone(id)) as MindMapSummary;
      const topicId = summary.topicId;
      ownedTopics.set(topicId, isLifecycle(operation, 'DELETE') ? 'deleted' : 'created');
    }
    const candidate = { diff, done };
    if (isLifecycle(operation, 'ADD') || isLifecycle(operation, 'RESTORE'))
      return { group: 'add' as const, candidate, range: local! };
    if (isLifecycle(operation, 'DELETE')) groups.rangeDeletes.push(candidate);
    else groups.rangeUpdates.push(candidate);
    return undefined;
  };
  const rangeAdds: { candidate: Candidate; range: MindMapSummary | MindMapBoundary }[] = [];
  for (const kind of ['summaries', 'boundaries'] as const) {
    for (const id of [...structureDirty[kind]]) {
      const add = rangeCandidate(kind, id);
      if (add) rangeAdds.push(add);
    }
  }

  // Topics: parents before children (adds, restores and moves under new topics need their parent).
  const depth = (id: string): number => {
    let result = 0;
    const seen = new Set<string>();
    for (let topic = current[id]; topic?.parentId && !seen.has(topic.id); result++) {
      seen.add(topic.id);
      topic = current[topic.parentId];
    }
    return result;
  };
  const rank = (id: string) => (current[id] ? depth(id) : Number.MAX_SAFE_INTEGER);
  /** Only the topmost deletion is sent: the server deletes the subtree and reports it in the result. */
  const implied = (id: string) => {
    const base = server.get(id);
    return !!base && !current[id] && base.parentId !== null && removed.has(base.parentId);
  };
  /** Under a summary topic its summary creates in this batch: sent in the next batch. */
  const underCreatedSummaryTopic = (id: string) => {
    const seen = new Set<string>();
    for (
      let p = current[id]?.parentId ?? null;
      p !== null && !seen.has(p);
      p = current[p]?.parentId ?? null
    ) {
      seen.add(p);
      if (ownedTopics.get(p) === 'created') return true;
    }
    return false;
  };
  /**
   * A removed summary topic whose summary is gone on the server too (deleted there, e.g. normalised away by someone
   * else's move, its state still stashed while the topic is busy): the server deleted the topic with it.
   */
  const goneWithSummary = (id: string) => {
    const summaryId = server.get(id)?.summaryId;
    return (
      !!summaryId &&
      !current[id] &&
      !server.structure.summaries.get(summaryId) &&
      !structure.summaries[summaryId]
    );
  };
  const deferred = new Set<string>();
  for (const id of [...dirty].sort((a, b) => rank(a) - rank(b))) {
    // Left dirty: the batch result (or, when nothing is left to send, `settleLeftovers`) brings their server state.
    if (implied(id) || ownedTopics.has(id) || goneWithSummary(id)) continue;
    const confirmed = server.get(id);
    const base = confirmed && {
      ...confirmed,
      version: input.expectedVersion(id, confirmed.version),
    };
    const diff = diffTopic(base, current[id], server.tombstone(id));
    if (!diff) {
      dirty.delete(id);
      input.settled(id);
      continue;
    }
    const { operation } = diff;
    const done = () => dirty.delete(id);
    if (operation.type === 'ADD_TOPIC' || operation.type === 'RESTORE_TOPIC') {
      if (underCreatedSummaryTopic(id)) {
        deferred.add(id);
        continue;
      }
      groups.topicAdds.push({ diff, done });
    } else if (operation.type === 'DELETE_TOPIC') {
      groups.topicDeletes.push({ diff, done });
    } else {
      groups.topicUpdates.push({ diff, done });
    }
  }
  // The server normalises a range's members against its parent's children when the range is added, before the moves
  // of the batch: a range whose parent gains, loses or reorders a child in this batch is added in the next one. Moves
  // under a summary topic created in this batch come after it and do not count (they would wait for each other).
  const movedParents = new Set<string>();
  for (const { diff } of groups.topicUpdates) {
    const { operation } = diff;
    if (operation.type !== 'MOVE_TOPIC' || underCreatedSummaryTopic(operation.topicId)) continue;
    const from = server.get(operation.topicId)?.parentId;
    if (from) movedParents.add(from);
    if (operation.payload.parentId) movedParents.add(operation.payload.parentId);
  }
  // Ranges and relationships that need a deferred topic wait with it.
  const waitingSummaryTopics = new Set<string>();
  for (const { candidate, range } of rangeAdds) {
    const { operation } = candidate.diff;
    const waits =
      deferred.has(range.parentTopicId) ||
      range.memberIds.some((m) => deferred.has(m)) ||
      (isLifecycle(operation, 'ADD') && movedParents.has(range.parentTopicId));
    if (!waits) {
      groups.rangeAdds.push(candidate);
    } else if (operation.type === 'ADD_SUMMARY' || operation.type === 'RESTORE_SUMMARY') {
      // Its summary topic does not exist on the server yet: what needs it waits too.
      const topicId = (range as MindMapSummary).topicId;
      waitingSummaryTopics.add(topicId);
      deferred.add(topicId);
    }
  }
  if (waitingSummaryTopics.size > 0) {
    const underWaiting = (id: string) => {
      const seen = new Set<string>();
      for (
        let p = current[id]?.parentId ?? null;
        p !== null && !seen.has(p);
        p = current[p]?.parentId ?? null
      ) {
        seen.add(p);
        if (waitingSummaryTopics.has(p)) return true;
      }
      return false;
    };
    groups.topicUpdates = groups.topicUpdates.filter(
      ({ diff: { operation } }) => !('topicId' in operation && underWaiting(operation.topicId)),
    );
  }

  for (const id of [...structureDirty.relationships]) {
    const confirmed = server.structure.relationships.get(id);
    const base = confirmed && {
      ...confirmed,
      version: input.expectedStructureVersion('relationships', id, confirmed.version),
    };
    const local = structure.relationships[id];
    const done = () => structureDirty.relationships.delete(id);
    const skip = () => {
      done();
      input.settledStructure('relationships', id);
    };
    // Deleted with an endpoint by the server.
    if (base && !local && (!current[base.fromTopicId] || !current[base.toTopicId])) {
      skip();
      continue;
    }
    const diff = diffRelationship(base, local, server.structure.relationships.tombstone(id));
    if (!diff) {
      skip();
      continue;
    }
    const { operation } = diff;
    if (isLifecycle(operation, 'ADD') || isLifecycle(operation, 'RESTORE')) {
      if (local && (deferred.has(local.fromTopicId) || deferred.has(local.toTopicId))) continue;
      groups.relationshipAdds.push({ diff, done });
    } else if (isLifecycle(operation, 'DELETE')) {
      groups.relationshipDeletes.push({ diff, done });
    } else {
      groups.relationshipUpdates.push({ diff, done });
    }
  }

  // Whole candidates only: an operation that must follow another in the same batch (`then`) is never cut off.
  const ordered: Candidate[] = [];
  let count = 0;
  for (const candidate of [
    ...groups.topicAdds,
    ...groups.rangeAdds,
    ...groups.relationshipAdds,
    ...groups.topicUpdates,
    ...groups.rangeUpdates,
    ...groups.relationshipUpdates,
    ...groups.relationshipDeletes,
    ...groups.rangeDeletes,
    ...groups.topicDeletes,
  ]) {
    const size = candidate.diff.then ? 2 : 1;
    if (count + size > input.limit) break;
    ordered.push(candidate);
    count += size;
  }
  for (const { diff, done } of ordered) if (!diff.partial) done();
  return ordered.flatMap(({ diff }) =>
    diff.then ? [diff.operation, diff.then] : [diff.operation],
  );
}
