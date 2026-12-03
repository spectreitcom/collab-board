import type {
  MindMapConflict,
  MindMapOperation,
  MindMapOperationResult,
  MindMapSettings,
  MindMapTopic,
} from '@board/contracts';

import {
  type AnyStructureObject,
  emptyLists,
  emptyStates,
  idSets,
  type MindMapStructure,
  noStructureIds,
  pushTo,
  sameStructureObject,
  setState,
  STRUCTURE_KINDS,
  type StructureIds,
  type StructureLists,
  type StructureStates,
} from '../model/structure';
import type { DirtyStructure } from './batch-builder';
import type { ConfirmedState, StructureSets } from './confirmed-state';
import type { MindMapSyncApi } from './mindmap-sync';
import { type MindMapAdoption, structureTargetOf } from './mindmap-adoption';
import { type ExistingAdd, findServerState, requestedParent } from './rejections';

/** Server states for the editor: topics and structure objects. */
export interface Reconciled {
  topics: MindMapTopic[];
  structure: StructureLists;
}

/** Topic and structure conflicts taken over from the server. */
export interface TakenConflicts extends Reconciled {
  /** Conflicting topics. */
  conflicting: Set<string>;
  /** Conflicting structure objects per kind. */
  conflictingStructure: StructureSets;
  /** Titles the user loses with conflicting topics. */
  lost: string[];
  now: string;
}

export interface StateReconcilerDeps {
  server: ConfirmedState;
  /** Locally changed topics and structure objects of the sync (shared, mutated here). */
  dirty: Set<string>;
  structureDirty: DirtyStructure;
  adoption: MindMapAdoption;
  api: MindMapSyncApi;
  boardId: string;
  topics(): Readonly<Record<string, MindMapTopic>>;
  structure(): MindMapStructure;
  /** The editor is being torn down: nothing is put into it. */
  frozen(): boolean;
  restoreLocal(
    states: ReadonlyMap<string, MindMapTopic | null>,
    settings: MindMapSettings | undefined,
    structure?: StructureStates,
  ): void;
}

/**
 * Brings the sync's view of local changes back in line with the server after a conflict, rejection or resolution:
 * which objects take their server state, which local changes are dropped, and the structure the store derived from
 * topics that take their server state (`resyncAround`).
 */
export class StateReconciler {
  constructor(private readonly deps: StateReconcilerDeps) {}

  /**
   * Server states of conflicting topics and structure objects (or their removal when they do not exist there); their
   * local changes are dropped. `lostTitle` gives the title the user loses with a conflicting topic.
   */
  takeConflicts(
    conflicts: readonly MindMapConflict[],
    lostTitle: (id: string, local: MindMapTopic | undefined) => string | undefined,
  ): TakenConflicts {
    const { server, dirty, adoption } = this.deps;
    const current = this.deps.topics();
    const now = new Date().toISOString();
    const structure = emptyLists();
    const conflictingStructure = this.takeStructureConflicts(conflicts, structure, now);
    const conflicting = new Set<string>();
    const topics: MindMapTopic[] = [];
    const lost: string[] = [];
    for (const conflict of conflicts) {
      if (conflict.target !== 'TOPIC') continue;
      const { id, current: state } = conflict;
      conflicting.add(id);
      const mine = lostTitle(id, current[id]);
      if (mine !== undefined && mine !== state?.title) lost.push(mine);
      dirty.delete(id);
      adoption.forget(id);
      server.unstash(id);
      if (state) {
        server.remember(state);
        topics.push(state);
      } else {
        // The topic does not exist on the server.
        const known = server.get(id) ?? current[id];
        server.forget(id);
        if (known) topics.push({ ...known, deletedAt: now });
      }
    }
    return { topics, structure, conflicting, conflictingStructure, lost, now };
  }

  /**
   * Conflicting relationships, boundaries and summaries take their server state (or disappear when they do not exist
   * there); their local changes are dropped. Returns their ids.
   */
  private takeStructureConflicts(
    conflicts: readonly MindMapConflict[],
    update: StructureLists,
    now: string,
  ): StructureSets {
    const kinds = {
      RELATIONSHIP: 'relationships',
      BOUNDARY: 'boundaries',
      SUMMARY: 'summaries',
    } as const;
    const ids = idSets();
    for (const conflict of conflicts) {
      if (conflict.target === 'TOPIC' || conflict.target === 'MAP') continue;
      const kind = kinds[conflict.target];
      const { id } = conflict;
      const server = conflict.current;
      const records = this.deps.server.records(kind);
      ids[kind].add(id);
      this.deps.structureDirty[kind].delete(id);
      this.deps.adoption.forgetStructure(kind, id);
      records.unstash(id);
      if (server) {
        records.remember(server);
        pushTo(update, kind, server);
      } else {
        const known = records.get(id) ?? this.deps.structure()[kind][id];
        records.forget(id);
        if (known) pushTo(update, kind, { ...known, deletedAt: now });
      }
    }
    return ids;
  }

  /**
   * Confirmed states of topics and structure objects whose changes the server rejected, with the structure the store
   * derived from the reverted topics (`resyncAround`). Their local changes are dropped.
   */
  revert(ids: readonly string[], structure: StructureIds = noStructureIds()): Reconciled {
    const { server, dirty, structureDirty } = this.deps;
    const topics: MindMapTopic[] = [];
    const update = emptyLists();
    const now = new Date().toISOString();
    const current = this.deps.topics();
    const local = this.deps.structure();
    // A summary is added, deleted and restored with its summary topic (S2): the topic is reverted with it.
    const reverted = new Set(ids);
    for (const id of structure.summaries) {
      const topicId = (server.structure.summaries.known(id) ?? local.summaries[id])?.topicId;
      if (topicId) reverted.add(topicId);
    }
    for (const id of reverted) {
      dirty.delete(id);
      const confirmed = server.get(id);
      if (confirmed) topics.push(confirmed);
      else if (current[id]) topics.push({ ...current[id], deletedAt: now });
    }
    for (const kind of STRUCTURE_KINDS) {
      for (const id of structure[kind]) {
        structureDirty[kind].delete(id);
        const confirmed = server.records(kind).get(id);
        const mine = local[kind][id];
        if (confirmed) pushTo(update, kind, confirmed);
        else if (mine) pushTo(update, kind, { ...mine, deletedAt: now });
      }
    }
    this.resyncAround(reverted, update, topics, now);
    return { topics, structure: update };
  }

  /**
   * Topics that take their server state (reverted, conflicting) take back the structure the store derived from their
   * local changes: relationships touching them, ranges of their parents and their summaries — those without changes of
   * their own get the server state. A summary coming back brings back its summary topic.
   */
  resyncAround(
    topicIds: ReadonlySet<string>,
    update: StructureLists,
    out: MindMapTopic[],
    now: string,
  ): void {
    if (topicIds.size === 0) return;
    const { server, dirty, structureDirty } = this.deps;
    const current = this.deps.topics();
    const local = this.deps.structure();
    const parents = new Set(topicIds);
    for (const id of topicIds)
      for (const topic of [server.get(id), current[id]])
        if (topic?.parentId) parents.add(topic.parentId);
    const related = (object: AnyStructureObject): boolean =>
      'fromTopicId' in object
        ? topicIds.has(object.fromTopicId) || topicIds.has(object.toTopicId)
        : parents.has(object.parentTopicId) ||
          ('topicId' in object && topicIds.has(object.topicId));
    const taken = new Set(
      STRUCTURE_KINDS.flatMap((kind) => update[kind].map((o) => `${kind}:${o.id}`)),
    );
    for (const kind of STRUCTURE_KINDS) {
      const records = server.records(kind);
      const mine: Readonly<Record<string, AnyStructureObject>> = local[kind];
      const candidates = new Set([...Object.keys(mine), ...records.liveIds()]);
      for (const id of candidates) {
        if (structureDirty[kind].has(id) || taken.has(`${kind}:${id}`)) continue;
        const confirmed = records.get(id);
        const object = confirmed ?? mine[id]!;
        if (!related(object) || sameStructureObject(kind, mine[id], confirmed)) continue;
        pushTo(update, kind, confirmed ?? { ...object, deletedAt: now });
        if (kind !== 'summaries' || !confirmed || !('topicId' in confirmed)) continue;
        const topicId = confirmed.topicId;
        const topic = server.get(topicId);
        if (topic && !current[topicId]) {
          dirty.delete(topicId);
          out.push(topic);
        }
      }
    }
  }

  /**
   * The server placed topics elsewhere than asked (parent deleted → re-attached, move would create a cycle →
   * rejected). Topics edited again in flight only had their metadata acknowledged: take the server placement too,
   * unless the user moved them again meanwhile. A relationship the server dropped (an endpoint was deleted meanwhile)
   * takes its server state silently. Normalised ranges came with the result (`RANGE_NORMALISED` needs nothing more).
   */
  resolutions(operations: readonly MindMapOperation[], result: MindMapOperationResult): Reconciled {
    const { server, dirty } = this.deps;
    const current = this.deps.topics();
    const placed: MindMapTopic[] = [];
    const dropped = emptyLists();
    const now = new Date().toISOString();
    for (const resolution of result.resolutions) {
      if (resolution.kind === 'RELATIONSHIP_DROPPED') {
        const id = resolution.relationshipId;
        this.deps.structureDirty.relationships.delete(id);
        this.deps.adoption.forgetStructure('relationships', id);
        const known = server.structure.relationships.known(id);
        const local = this.deps.structure().relationships[id];
        if (known) pushTo(dropped, 'relationships', known);
        else if (local) pushTo(dropped, 'relationships', { ...local, deletedAt: now });
        continue;
      }
      if (!('topicId' in resolution)) continue;
      const { topicId } = resolution;
      const state = server.get(topicId);
      const local = current[topicId];
      if (!state || !local || !dirty.has(topicId)) continue;
      const requested = requestedParent(operations, topicId);
      if (requested !== undefined && local.parentId !== requested) continue;
      const { parentId, orderKey, side, version, updatedBy, updatedAt } = state;
      placed.push({ ...local, parentId, orderKey, side, version, updatedBy, updatedAt });
    }
    return { topics: placed, structure: dropped };
  }

  /**
   * An added topic, relationship, boundary or summary already exists on the server (e.g. its add was saved but the
   * response lost, or an adopted object was saved, or deleted by someone else, meanwhile): learn its server state from
   * the journal (a summary's with its summary topic), so that the next batch restores or updates it instead.
   */
  async recoverExisting(adopted: boolean, operation: ExistingAdd): Promise<boolean> {
    if (operation.type === 'ADD_TOPIC') return this.recoverTopic(adopted, operation);
    const { server, api, boardId } = this.deps;
    const target = structureTargetOf(operation)!;
    const { kind, id } = target;
    const state = await findServerState(api, boardId, kind, id);
    if (!state) return false;
    const records = server.records(kind);
    records.remember(state);
    records.unstash(id);
    const topic =
      'topicId' in state ? await findServerState(api, boardId, 'topics', state.topicId) : undefined;
    if (topic) {
      server.remember(topic);
      server.unstash(topic.id);
    }
    if (!adopted) {
      this.deps.structureDirty[kind].add(id);
      if (topic) this.deps.dirty.add(topic.id);
      return true;
    }
    // The editor does not hold the adopted object yet: put the added state back as a local change.
    const structure = emptyStates();
    const topics = new Map<string, MindMapTopic | null>();
    if (operation.type === 'ADD_SUMMARY') {
      const { title, ...range } = operation.payload;
      setState(structure, kind, id, { ...state, ...range, deletedAt: null });
      if (topic) topics.set(topic.id, { ...topic, title, deletedAt: null });
    } else {
      setState(structure, kind, id, { ...state, ...operation.payload, deletedAt: null });
    }
    if (!this.deps.frozen()) this.deps.restoreLocal(topics, undefined, structure);
    return true;
  }

  private async recoverTopic(
    adopted: boolean,
    operation: Extract<MindMapOperation, { type: 'ADD_TOPIC' }>,
  ): Promise<boolean> {
    const { server } = this.deps;
    const state = await findServerState(
      this.deps.api,
      this.deps.boardId,
      'topics',
      operation.topicId,
    );
    if (!state) return false;
    server.remember(state);
    server.unstash(state.id);
    if (adopted) {
      // The editor does not hold the adopted topic yet.
      const { parentId, orderKey, side, title } = operation.payload;
      const local = { ...state, parentId, orderKey, side, title, deletedAt: null };
      if (!this.deps.frozen()) this.deps.restoreLocal(new Map([[state.id, local]]), undefined);
    } else {
      this.deps.dirty.add(state.id);
    }
    return true;
  }
}
