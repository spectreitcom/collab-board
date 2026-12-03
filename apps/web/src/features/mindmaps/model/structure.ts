import type {
  MindMapBoundary,
  MindMapRelationship,
  MindMapSummary,
  MindMapTopic,
} from '@board/contracts';
import { compareTopicOrder } from '@board/mindmap-engine';

import { sameValue } from './topic-content';

/*
 * Relationships, boundaries and summaries in the editor model, and the rules the server applies to them (spec MM3,
 * mirrored locally so the editor shows what the server will store): deleting topics deletes the relationships touching
 * them and the summaries of deleted summary topics; a deleted summary takes its summary topic subtree; after a child
 * of a parent is added, moved, deleted or restored, the parent's ranges keep the longest contiguous run of their
 * members (`normalizeRange`), or are deleted when none is left.
 */

/** Live relationships, boundaries and summaries by id. */
export interface MindMapStructure {
  relationships: Record<string, MindMapRelationship>;
  boundaries: Record<string, MindMapBoundary>;
  summaries: Record<string, MindMapSummary>;
}

export type StructureKind = keyof MindMapStructure;
export type StructureObject<K extends StructureKind> = MindMapStructure[K][string];

export const STRUCTURE_KINDS = [
  'relationships',
  'boundaries',
  'summaries',
] as const satisfies readonly StructureKind[];

/** Ids per kind (changed, dirty, touched by a batch). */
export type StructureIds = { [K in StructureKind]: readonly string[] };

/** States to put back per kind (null = absent). */
export type StructureStates = {
  [K in StructureKind]?: ReadonlyMap<string, StructureObject<K> | null>;
};

/** Server states of objects per kind (soft-deleted ones included). */
export type StructureUpdate = { [K in StructureKind]?: readonly StructureObject<K>[] };

export function emptyStructure(): MindMapStructure {
  return { relationships: {}, boundaries: {}, summaries: {} };
}

export function noStructureIds(): StructureIds {
  return { relationships: [], boundaries: [], summaries: [] };
}

export function hasStructureIds(ids: Partial<StructureIds> | undefined): boolean {
  return !!ids && STRUCTURE_KINDS.some((kind) => (ids[kind]?.length ?? 0) > 0);
}

/** The live objects of a snapshot (or any lists) as records. */
export function structureOf(lists: {
  relationships?: readonly MindMapRelationship[];
  boundaries?: readonly MindMapBoundary[];
  summaries?: readonly MindMapSummary[];
}): MindMapStructure {
  const live = <T extends { id: string; deletedAt: string | null }>(items: readonly T[] = []) =>
    Object.fromEntries(items.filter((item) => item.deletedAt === null).map((i) => [i.id, i]));
  return {
    relationships: live(lists.relationships),
    boundaries: live(lists.boundaries),
    summaries: live(lists.summaries),
  };
}

/** Same document content (server metadata — version, timestamps — is ignored). */
export function sameStructureObject<K extends StructureKind>(
  kind: K,
  a: StructureObject<K> | null | undefined,
  b: StructureObject<K> | null | undefined,
): boolean {
  if (!a || !b) return !a && !b;
  const fields: readonly string[] =
    kind === 'relationships'
      ? ['fromTopicId', 'toTopicId', 'label', 'controls', 'startArrow', 'endArrow']
      : kind === 'boundaries'
        ? ['parentTopicId', 'memberIds', 'title']
        : ['parentTopicId', 'memberIds', 'topicId'];
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  return a.id === b.id && fields.every((field) => sameValue(left[field], right[field]));
}

/** `ids` and all their descendants among `topics`. */
export function withDescendants(
  topics: Readonly<Record<string, MindMapTopic>>,
  ids: Iterable<string>,
): Set<string> {
  const children = new Map<string, string[]>();
  for (const topic of Object.values(topics)) {
    if (topic.parentId === null) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic.id);
    else children.set(topic.parentId, [topic.id]);
  }
  const result = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id) || !topics[id]) continue;
    result.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return result;
}

/** The ordinary children of `parentId` (summary topics excluded) in sibling order. */
export function orderedChildren(
  topics: Readonly<Record<string, MindMapTopic>>,
  parentId: string,
): string[] {
  return Object.values(topics)
    .filter((topic) => topic.parentId === parentId && topic.summaryId === null)
    .sort(compareTopicOrder)
    .map((topic) => topic.id);
}

/**
 * The range rule (same as the server's): the longest contiguous run of `memberIds` among `orderedChildIds`, in sibling
 * order; the first run wins a tie. Empty when no member is a child.
 */
export function normalizeRange(
  memberIds: readonly string[],
  orderedChildIds: readonly string[],
): string[] {
  const members = new Set(memberIds);
  let best: string[] = [];
  let run: string[] = [];
  for (const id of orderedChildIds) {
    if (members.has(id)) {
      run.push(id);
      continue;
    }
    if (run.length > best.length) best = run;
    run = [];
  }
  return run.length > best.length ? run : best;
}

export const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** A mutable editor model (an immer draft of the store). */
export interface ModelDraft extends MindMapStructure {
  topics: Record<string, MindMapTopic>;
}

export interface SettleResult {
  /** Topics removed by the cascade (summary topic subtrees). */
  removedTopics: string[];
  /** Relationships, boundaries and summaries the cascade changed or removed. */
  touched: { [K in StructureKind]: Set<string> };
}

/**
 * Applies the server's cascades to a model after a local edit: `affected` holds the parents whose children changed
 * (and removed topics), `removedSummaryTopics` the summary topics of summaries the edit removed. Mutates `draft`.
 */
export function settleStructure(
  draft: ModelDraft,
  affected: Iterable<string>,
  removedSummaryTopics: Iterable<string> = [],
  now = new Date().toISOString(),
): SettleResult {
  const parents = new Set(affected);
  const result: SettleResult = {
    removedTopics: [],
    touched: { relationships: new Set(), boundaries: new Set(), summaries: new Set() },
  };
  const removeSubtree = (id: string) => {
    for (const removed of withDescendants(draft.topics, [id])) {
      const parentId = draft.topics[removed]!.parentId;
      if (parentId !== null) parents.add(parentId);
      parents.add(removed);
      delete draft.topics[removed];
      result.removedTopics.push(removed);
    }
  };
  for (const id of removedSummaryTopics) removeSubtree(id);

  for (let again = true; again;) {
    again = false;
    for (const kind of ['boundaries', 'summaries'] as const) {
      const ranges: Record<string, MindMapBoundary | MindMapSummary> = draft[kind];
      for (const range of Object.values(ranges)) {
        const summaryTopic = 'topicId' in range ? range.topicId : null;
        if (summaryTopic !== null && !draft.topics[summaryTopic]) {
          // The summary topic was deleted: the summary goes with it.
          delete ranges[range.id];
          result.touched[kind].add(range.id);
          continue;
        }
        const parentLive = !!draft.topics[range.parentTopicId];
        if (parentLive && !parents.has(range.parentTopicId)) continue;
        const members = parentLive
          ? normalizeRange(range.memberIds, orderedChildren(draft.topics, range.parentTopicId))
          : [];
        if (members.length === 0) {
          delete ranges[range.id];
          result.touched[kind].add(range.id);
          if (summaryTopic !== null && draft.topics[summaryTopic]) {
            removeSubtree(summaryTopic);
            again = true;
          }
        } else if (!sameIds(members, range.memberIds)) {
          range.memberIds = members;
          range.updatedAt = now;
          result.touched[kind].add(range.id);
        }
      }
    }
  }

  for (const relationship of Object.values(draft.relationships)) {
    if (draft.topics[relationship.fromTopicId] && draft.topics[relationship.toTopicId]) continue;
    delete draft.relationships[relationship.id];
    result.touched.relationships.add(relationship.id);
  }
  return result;
}
