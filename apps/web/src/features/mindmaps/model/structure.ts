import type {
  MindMapBoundary,
  MindMapRelationship,
  MindMapSummary,
  MindMapTopic,
} from '@board/contracts';
import { compareTopicOrder, type TreeExtras } from '@board/mindmap-engine';

import { sameValue } from './topic-content';

/*
 * Relationships, boundaries and summaries in the editor model, and the rules the server applies to them (spec MM3,
 * mirrored locally so the editor shows what the server will store): deleting topics deletes the relationships touching
 * them and the summaries of deleted summary topics; a deleted summary takes its summary topic subtree; after a child
 * of a parent is added, moved, deleted or restored, the parent's ranges keep the longest contiguous run of their
 * members, after topics that became children between members joined (`normalizeRange`, ruling S12), or are deleted
 * when none is left.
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

/** Any relationship, boundary or summary. */
export type AnyStructureObject = StructureObject<StructureKind>;

/** One value per kind, made by `make` (e.g. `perKind(() => new Set<string>())`). */
export function perKind<T>(make: (kind: StructureKind) => T): { [K in StructureKind]: T } {
  return {
    relationships: make('relationships'),
    boundaries: make('boundaries'),
    summaries: make('summaries'),
  };
}

/** Sets of ids per kind. */
export type StructureIdSets = { [K in StructureKind]: Set<string> };

export const idSets = (): StructureIdSets => perKind(() => new Set<string>());

export const idsOfSets = (sets: { [K in StructureKind]: ReadonlySet<string> }): StructureIds =>
  perKind((kind) => [...sets[kind]]);

/** Lists of objects per kind (server states for the editor). */
export type StructureLists = { [K in StructureKind]: StructureObject<K>[] };

export const emptyLists = (): StructureLists =>
  perKind((): AnyStructureObject[] => []) as StructureLists;

/** Adds an object of `kind` to its list. */
export function pushTo(lists: StructureLists, kind: StructureKind, item: AnyStructureObject): void {
  (lists[kind] as AnyStructureObject[]).push(item);
}

/** States to put back per kind (null = absent), mutable. */
export type StructureStateMaps = { [K in StructureKind]: Map<string, StructureObject<K> | null> };

export const emptyStates = (): StructureStateMaps =>
  perKind(() => new Map<string, AnyStructureObject | null>()) as StructureStateMaps;

/** Sets a state of `kind`. */
export function setState(
  states: StructureStateMaps,
  kind: StructureKind,
  id: string,
  item: AnyStructureObject | null,
): void {
  (states[kind] as Map<string, AnyStructureObject | null>).set(id, item);
}

/** The objects of `kind` as a record of the common object type. */
export const recordsOf = (
  structure: MindMapStructure,
  kind: StructureKind,
): Record<string, AnyStructureObject> => structure[kind];

/** The objects of `kind` in an update (none when absent). */
export const listOf = (
  update: StructureUpdate | undefined,
  kind: StructureKind,
): readonly AnyStructureObject[] => update?.[kind] ?? [];

/** The states of `kind` to put back (none when absent). */
export const statesOf = (
  states: StructureStates | undefined,
  kind: StructureKind,
): ReadonlyMap<string, AnyStructureObject | null> => states?.[kind] ?? new Map();

export function emptyStructure(): MindMapStructure {
  return { relationships: {}, boundaries: {}, summaries: {} };
}

export function noStructureIds(): StructureIds {
  return perKind(() => []);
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

/** Boundaries, summaries and relationships as `buildTree` takes them (absent kinds: none). */
export function treeExtrasOf(structure: Partial<MindMapStructure>): TreeExtras {
  return {
    ranges: [
      ...Object.values(structure.boundaries ?? {}).map((boundary) => ({
        id: boundary.id,
        kind: 'BOUNDARY' as const,
        parentTopicId: boundary.parentTopicId,
        memberIds: boundary.memberIds,
        topicId: null,
      })),
      ...Object.values(structure.summaries ?? {}).map((summary) => ({
        id: summary.id,
        kind: 'SUMMARY' as const,
        parentTopicId: summary.parentTopicId,
        memberIds: summary.memberIds,
        topicId: summary.topicId,
      })),
    ],
    relationships: Object.values(structure.relationships ?? {}).map((relationship) => ({
      id: relationship.id,
      fromTopicId: relationship.fromTopicId,
      toTopicId: relationship.toTopicId,
      controls: relationship.controls,
    })),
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

/** What `normalizeRange` needs to know about the topics that moved (rulings S12b, S12c). */
export interface RangeMoves {
  /** The current parent of a live topic (`undefined` when unknown or deleted). */
  parentOf?: (topicId: string) => string | null | undefined;
  /** The parent of a topic before the operation (`undefined` when it was absent or deleted). */
  parentBefore?: (topicId: string) => string | null | undefined;
  /** The range's members before the operation, when they may differ from `memberIds`. */
  membersBefore?: readonly string[];
}

/**
 * The range rule, exactly as the server's (`apps/api/.../domain/range-rules.ts`): `newcomers` are the children that
 * became children of the parent in the operation (added, moved in from another parent or from floating, restored).
 * Ruling S12: a newcomer strictly between two members (the first and the last member in sibling order) joins the
 * members first; then the longest contiguous run of members among `orderedChildIds` is kept, in sibling order, the
 * first run winning a tie. Siblings that were children already (a reorder) never join. Empty when no member is a
 * child.
 *
 * Before that, a newcomer takes the place of a member it replaces (insert parent and its undo are exact inverses):
 * S12b – it is now the parent of a member (it wrapped the member); S12c – its parent before the operation was a member
 * (before or now) that is no longer a child of the range parent (the wrapper was deleted or moved away: unwrap).
 */
export function normalizeRange(
  memberIds: readonly string[],
  orderedChildIds: readonly string[],
  newcomers: ReadonlySet<string> = new Set(),
  {
    parentOf = () => undefined,
    parentBefore = () => undefined,
    membersBefore = [],
  }: RangeMoves = {},
): string[] {
  const members = new Set(memberIds);
  const children = new Set(orderedChildIds);
  // S12b: wrapped a member. S12c: was the child of a member that has left the range parent.
  const wrappers = new Set([...members].map(parentOf));
  const left = new Set([...memberIds, ...membersBefore].filter((id) => !children.has(id)));
  for (const id of orderedChildIds) {
    if (!newcomers.has(id)) continue;
    const parentBeforeId = parentBefore(id);
    if (wrappers.has(id) || (typeof parentBeforeId === 'string' && left.has(parentBeforeId)))
      members.add(id);
  }
  const first = orderedChildIds.findIndex((id) => members.has(id));
  const last = orderedChildIds.findLastIndex((id) => members.has(id));
  for (let i = first + 1; i < last; i++) {
    const id = orderedChildIds[i]!;
    if (newcomers.has(id)) members.add(id);
  }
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

/**
 * The `newcomers` of `normalizeRange`: those of `children` (of `parentId`) that were not live children of `parentId`
 * in the `before` state (`before(id)` is the topic before the operation, `undefined` when absent or deleted).
 */
export function newcomersAmong(
  children: readonly string[],
  parentId: string,
  before: (id: string) => Pick<MindMapTopic, 'parentId'> | undefined,
): Set<string> {
  return new Set(children.filter((id) => before(id)?.parentId !== parentId));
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

export interface SettleOptions {
  /** Summary topics of summaries the edit removed. */
  removedSummaryTopics?: Iterable<string>;
  /** Topics before the edit: children that were not children of their parent there are newcomers (S12). */
  before?: Readonly<Record<string, MindMapTopic>>;
  now?: string;
}

/**
 * Applies the server's cascades to a model after a local edit: `affected` holds the parents whose children changed
 * (and removed topics). Mutates `draft`.
 */
export function settleStructure(
  draft: ModelDraft,
  affected: Iterable<string>,
  { removedSummaryTopics = [], before, now = new Date().toISOString() }: SettleOptions = {},
): SettleResult {
  const parents = new Set(affected);
  const result: SettleResult = {
    removedTopics: [],
    touched: idSets(),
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
        const children = parentLive ? orderedChildren(draft.topics, range.parentTopicId) : [];
        const members = parentLive
          ? normalizeRange(
              range.memberIds,
              children,
              before
                ? newcomersAmong(children, range.parentTopicId, (id) => before[id])
                : new Set(),
              {
                parentOf: (id) => draft.topics[id]?.parentId,
                parentBefore: (id) => before?.[id]?.parentId,
              },
            )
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
