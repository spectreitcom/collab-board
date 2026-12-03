import type {
  CommittedMindMapOperation,
  MindMapBoundary,
  MindMapConflict,
  MindMapOperation,
  MindMapOperationRequest,
  MindMapOperationResult,
  MindMapRelationship,
  MindMapSettings,
  MindMapSummary,
  MindMapTopic,
} from '@board/contracts';
import { ApiError, type MindMapsApi, mindMapConflictsOf } from '@board/api-client';

import { isRetryable, retryDelay } from '~/lib/sync/retry';
import type { SyncStatus } from '~/lib/sync/sync-store';

import {
  type MindMapStructure,
  noStructureIds,
  sameStructureObject,
  STRUCTURE_KINDS,
  type StructureIds,
  type StructureKind,
  type StructureObject,
  type StructureStates,
  type StructureUpdate,
} from '../model/structure';
import { buildBatch, type DirtyStructure } from './batch-builder';
import {
  type ConfirmedRecords,
  ConfirmedState,
  type EditorUpdate,
  hasUpdate,
  type StructureSets,
} from './confirmed-state';
import { MindMapAdoption, structureIdsOf, structureTargetOf, topicIdsOf } from './mindmap-adoption';
import type { MindMapQueue, QueueEntry } from './offline-queue';
import { QueuePersister, type UnsavedWork } from './queue-persister';
import {
  findServerState,
  halves,
  isBoardRejection,
  isRequestRefused,
  rejectedTitle,
  requestedParent,
} from './rejections';
import { settingsChanges } from '../model/topic-content';

/** Batches stay well below the API limit (200 operations). */
const MAX_BATCH_OPERATIONS = 100;

/** Local changes are sent this long after the last one (at most `maxDelayMs` after the first). */
export const SAVE_DEBOUNCE_MS = 500;

export const CONFLICT_MESSAGE = 'This map was changed by someone else.';
export const REJECTED_MESSAGE = 'Some changes could not be saved.';
/** A topic image the server refused (not a READY asset of this board): the image change was undone. */
export const IMAGE_REJECTED_MESSAGE =
  "Some changes could not be saved: this image can't be used on this map.";
export const ACCESS_LOST_MESSAGE =
  'Unsaved changes to this map could not be saved because you no longer have access.';
export const PERSIST_FAILED_MESSAGE =
  'Offline protection unavailable: changes are saved only while this tab is open.';
export const REQUEST_REFUSED_MESSAGE =
  'The server refused to save changes — they are kept and sent again. Reloading the page may help.';

export type MindMapSyncApi = Pick<MindMapsApi, 'apply' | 'changes'>;
/** A change committed on the server (by anyone): the resulting topic, structure object and settings states. */
export type RemoteMindMapChange = Pick<CommittedMindMapOperation, 'topics' | 'settings'> &
  Partial<Pick<CommittedMindMapOperation, 'relationships' | 'boundaries' | 'summaries'>>;

export interface MindMapSyncOptions {
  boardId: string;
  userId: string;
  /** Identifies this editor instance in the operation journal and the offline queue. */
  clientId: string;
  /** Snapshot the editor was loaded from. */
  revision: string;
  confirmed: {
    topics: readonly MindMapTopic[];
    settings: MindMapSettings;
    relationships?: readonly MindMapRelationship[];
    boundaries?: readonly MindMapBoundary[];
    summaries?: readonly MindMapSummary[];
  };
  api: MindMapSyncApi;
  /** Persists unsaved work (offline, tab close); omitted: nothing is persisted. */
  queue?: Pick<MindMapQueue, 'save' | 'remove'>;
  /** Current local editor model. */
  topics(): Readonly<Record<string, MindMapTopic>>;
  /** Current local relationships, boundaries and summaries (none when omitted). */
  structure?(): MindMapStructure;
  settings(): MindMapSettings | null;
  /** Replaces local state with server state (soft-deleted objects are removed). */
  applyAuthoritative(
    topics: readonly MindMapTopic[],
    settings?: MindMapSettings,
    structure?: StructureUpdate,
  ): void;
  /** Takes over server metadata (versions) of committed objects that were edited again meanwhile. */
  acknowledge(
    topics: readonly MindMapTopic[],
    settings?: MindMapSettings,
    structure?: StructureUpdate,
  ): void;
  /** Puts adopted unsaved states back into the editor as a local change (null = deleted). */
  restoreLocal(
    states: ReadonlyMap<string, MindMapTopic | null>,
    settings: MindMapSettings | undefined,
    structure?: StructureStates,
  ): void;
  onStatus(status: SyncStatus, message: string | null): void;
  /**
   * Local changes were dropped: others changed the same topics (`CONFLICT_MESSAGE`) or the server rejected them
   * (`REJECTED_MESSAGE`). `lostText` holds the user's dropped titles, so they can be copied.
   */
  onConflict(message: string, lostText?: string): void;
  /**
   * The offline queue cannot be written (reported once per session): unsaved work is lost if the tab closes. Shown
   * apart from the save status, which keeps changing.
   */
  onPersistFailure?(message: string): void;
  onRevision?(revision: string): void;
  /** Quiet period after the last change before saving (autosave). */
  debounceMs?: number;
  /** Continuous editing is still saved at least this often. */
  maxDelayMs?: number;
}

interface PendingBatch {
  request: MindMapOperationRequest;
  /** Topics the batch touches. */
  ids: string[];
  /** Relationships, boundaries and summaries the batch touches. */
  structure: StructureIds;
  settings: boolean;
  /** The queue of a previous session this batch comes from. */
  adopted: QueueEntry | null;
}

function newer(a: string, b: string): string {
  return BigInt(a) >= BigInt(b) ? a : b;
}

const EMPTY_STRUCTURE: MindMapStructure = { relationships: {}, boundaries: {}, summaries: {} };

type MutableUpdate = { [K in StructureKind]: StructureObject<K>[] };

const emptyStructureUpdate = (): MutableUpdate => ({
  relationships: [],
  boundaries: [],
  summaries: [],
});

/** Adds a server state of `kind` to an update for the editor. */
function pushUpdate(
  update: MutableUpdate,
  kind: StructureKind,
  item: StructureObject<StructureKind>,
) {
  (update[kind] as StructureObject<StructureKind>[]).push(item);
}

/**
 * Persists local mind map edits as operation batches (spec "Saving model in the editor"), mirroring `CanvasSync`:
 * the editor reports changed topic ids; after a quiet period the difference between the server-confirmed state and
 * the local state becomes one batch, sent one batch at a time.
 * - A batch failing for transient reasons is re-sent unchanged (same operation id).
 * - A version conflict takes the server state of the conflicting topics, drops the local change to them (reported
 *   through `onConflict`) and re-sends the rest.
 * - A batch the server rejects for one of its operations is re-sent in halves until the rejected operations are
 *   isolated: everything else is saved, only those are dropped (and reported).
 * - A commit that skips revisions pulls the missed changes.
 * Unsaved work is mirrored to the offline queue (`QueuePersister`); queues of earlier sessions are adopted
 * (`MindMapAdoption`).
 */
export class MindMapSync {
  private readonly server: ConfirmedState;
  private readonly dirty = new Set<string>();
  private readonly structureDirty: DirtyStructure = {
    relationships: new Set(),
    boundaries: new Set(),
    summaries: new Set(),
  };
  private settingsDirty = false;
  /** Prepared batches sent before new local changes: halves of rejected batches, rests of adopted ones. */
  private readonly pieces: PendingBatch[] = [];
  /** Titles of dropped (rejected) changes, reported when the run ends. */
  private readonly rejected: string[] = [];
  /** A rejected operation was an image the server cannot use (ASSET_NOT_USABLE). */
  private imageRejected = false;
  private readonly adoption: MindMapAdoption;
  private readonly persister: QueuePersister;
  private revision: string;
  private pending: PendingBatch | null = null;
  private running: Promise<void> | null = null;
  private pulling: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChangeAt: number | null = null;
  private retryAttempt = 0;
  private notice: { status: SyncStatus; message: string } | null = null;
  private frozen: {
    topics: Readonly<Record<string, MindMapTopic>>;
    structure: MindMapStructure;
    settings: MindMapSettings | null;
  } | null = null;
  private stopped = false;

  constructor(private readonly options: MindMapSyncOptions) {
    this.revision = options.revision;
    this.server = new ConfirmedState(
      options.confirmed.topics,
      options.confirmed.settings,
      options.confirmed,
    );
    const { boardId, userId, clientId } = options;
    this.persister = new QueuePersister({
      queue: options.queue,
      key: { boardId, userId, clientId },
      work: () => this.unsavedWork(),
      topics: () => this.currentTopics(),
      structure: () => this.currentStructure(),
      settings: () => this.currentSettings(),
      onFailure: () => {
        if (!this.frozen) options.onPersistFailure?.(PERSIST_FAILED_MESSAGE);
      },
    });
    this.adoption = new MindMapAdoption({
      confirmed: (id) => this.server.get(id),
      confirmedStructure: (kind, id) => this.records(kind).get(id),
      confirmedSettings: () => this.server.settings,
      restoreLocal: (states, settings, structure) =>
        options.restoreLocal(states, settings, structure),
      persist: () => this.persister.now(),
      remove: (entry) => this.persister.remove(entry),
    });
  }

  get unsaved(): boolean {
    return this.unsavedWork() !== null || this.adoption.active || this.pieces.length > 0;
  }

  get baseRevision(): string {
    return this.revision;
  }

  /** Called with the ids of locally changed topics and structure objects (and whether the settings changed). */
  markChanged(ids: readonly string[], settings = false, structure?: Partial<StructureIds>): void {
    if (this.frozen) return;
    for (const id of ids) this.dirty.add(id);
    for (const kind of STRUCTURE_KINDS)
      for (const id of structure?.[kind] ?? []) this.structureDirty[kind].add(id);
    if (settings) this.settingsDirty = true;
    this.status('saving', this.adoption.notice);
    this.schedule();
    this.persister.schedule();
  }

  /**
   * Changes committed on the server (pulled, or later broadcast). Topics with local changes that are not saved yet
   * keep the local state: their next batch is still based on the version the user edited, so the server reports the
   * conflict instead of the change silently overwriting the other user's. Older states are ignored.
   */
  applyRemote(changes: readonly RemoteMindMapChange[]): void {
    this.applyToEditor(
      this.server.receive(changes, this.busyIds(), this.settingsBusy(), this.structureBusy()),
    );
  }

  /** Fetches the changes committed after the current revision (the window regained focus, a revision gap). */
  pull(): Promise<void> {
    this.pulling ??= this.fetchChanges().finally(() => {
      this.pulling = null;
    });
    return this.pulling;
  }

  /**
   * Takes over queues of earlier sessions: their in-flight batches are re-sent first (same operation ids), then their
   * unsaved topic states are put back into the editor and saved like local edits.
   */
  adopt(entries: readonly QueueEntry[]): Promise<void> {
    if (entries.length === 0 || this.stopped) return Promise.resolve();
    this.adoption.add(entries);
    this.status('saving', this.adoption.notice);
    return this.flush();
  }

  /** Sends everything now; resolves when nothing is left to send (or sending must wait for a retry). */
  flush(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.clearTimer();
    this.running ??= this.run().finally(() => {
      this.running = null;
      // Changes reported while the run was finishing (its last queue write) are sent by the next run.
      if (!this.stopped && !this.timer && this.unsaved) this.schedule();
    });
    return this.running;
  }

  /** Writes the unsaved work to the offline queue now (removes the queue when everything is saved). */
  persist(): Promise<void> {
    return this.persister.now();
  }

  /**
   * Stops reporting to the editor (it is being torn down), sends what is left based on the editor state at this
   * moment, and stops: what could not be sent stays in the offline queue for the next session.
   */
  async dispose(): Promise<void> {
    const structure = this.options.structure?.() ?? EMPTY_STRUCTURE;
    this.frozen = {
      topics: { ...this.options.topics() },
      structure: {
        relationships: { ...structure.relationships },
        boundaries: { ...structure.boundaries },
        summaries: { ...structure.summaries },
      },
      settings: this.options.settings(),
    };
    await this.flush();
    this.stopped = true;
    this.clearTimer();
    await this.persister.now();
  }

  /**
   * This tab's unsaved work: the batch being sent, local changes, and prepared pieces of its own batches (adopted
   * entries stay in their own queues until they are done).
   */
  private unsavedWork(): UnsavedWork | null {
    const waiting = this.pieces.filter((piece) => !piece.adopted);
    const dirty = new Set([...this.dirty, ...waiting.flatMap((piece) => piece.ids)]);
    const structure = {
      relationships: new Set<string>(),
      boundaries: new Set<string>(),
      summaries: new Set<string>(),
    };
    for (const kind of STRUCTURE_KINDS) {
      for (const id of this.structureDirty[kind]) structure[kind].add(id);
      for (const piece of waiting) for (const id of piece.structure[kind]) structure[kind].add(id);
    }
    const settings = this.settingsDirty || waiting.some((piece) => piece.settings);
    const structureCount = STRUCTURE_KINDS.reduce((n, kind) => n + structure[kind].size, 0);
    if (!this.pending && dirty.size === 0 && structureCount === 0 && !settings) return null;
    return { inFlight: this.pending?.request ?? null, dirty, structure, settings };
  }

  private schedule(): void {
    // While waiting to retry, the retry timer decides when to send.
    if (this.retryAttempt > 0 && this.timer) return;
    const now = Date.now();
    this.firstChangeAt ??= now;
    const { debounceMs = SAVE_DEBOUNCE_MS, maxDelayMs = 3_000 } = this.options;
    const delay = Math.max(0, Math.min(debounceMs, this.firstChangeAt + maxDelayMs - now));
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    this.firstChangeAt = null;
    for (;;) {
      if (!this.pending) {
        const piece = this.pieces.shift();
        const entry = piece ? undefined : this.adoption.next();
        if (entry && !entry.inFlight) {
          await this.adoption.finish(entry, this.frozen !== null);
          continue;
        }
        this.pending =
          piece ??
          (entry?.inFlight
            ? this.batchOf(entry.inFlight.operations, entry, entry.inFlight)
            : null) ??
          this.nextBatch();
        if (!this.pending) break;
        // Durable before it is sent: a closed tab re-sends it with the same operation id.
        await this.persister.now();
      }
      const batch = this.pending;
      this.status(this.retryAttempt > 0 ? 'retrying' : 'saving', this.adoption.notice);
      const done = await this.send(batch);
      this.releaseStash();
      if (!done) return;
      const entry = batch.adopted;
      if (entry && this.adoption.isOpen(entry) && !this.pieces.some((p) => p.adopted === entry))
        await this.adoption.finish(entry, this.frozen !== null);
    }
    this.releaseStash();
    this.adoption.settle();
    if (this.rejected.length > 0) {
      const lost = this.rejected.splice(0).filter((title) => title.length > 0);
      const message = this.imageRejected ? IMAGE_REJECTED_MESSAGE : REJECTED_MESSAGE;
      this.imageRejected = false;
      this.notice = { status: 'error', message };
      if (!this.frozen)
        this.options.onConflict(message, lost.length > 0 ? lost.join('\n') : undefined);
    }
    const notice = this.notice;
    this.notice = null;
    this.status(notice?.status ?? 'saved', notice?.message ?? null);
    await this.persister.now();
  }

  private currentTopics(): Readonly<Record<string, MindMapTopic>> {
    return this.frozen?.topics ?? this.options.topics();
  }

  private currentStructure(): MindMapStructure {
    return this.frozen?.structure ?? this.options.structure?.() ?? EMPTY_STRUCTURE;
  }

  private currentSettings(): MindMapSettings | null {
    return this.frozen ? this.frozen.settings : this.options.settings();
  }

  private records(kind: StructureKind): ConfirmedRecords<StructureObject<StructureKind>> {
    return this.server.structure[kind];
  }

  /** A prepared batch of `operations` (a fresh operation id unless `request` is re-sent unchanged). */
  private batchOf(
    operations: MindMapOperation[],
    adopted: QueueEntry | null,
    request?: MindMapOperationRequest,
  ): PendingBatch {
    return {
      ids: topicIdsOf(operations),
      structure: structureIdsOf(operations),
      settings: operations.some((op) => op.type === 'UPDATE_MAP'),
      adopted,
      request: request ?? {
        operationId: crypto.randomUUID(),
        boardId: this.options.boardId,
        clientId: this.options.clientId,
        baseRevision: this.revision,
        operations,
      },
    };
  }

  private nextBatch(): PendingBatch | null {
    const operations = buildBatch({
      topics: this.currentTopics(),
      structure: this.currentStructure(),
      server: this.server,
      dirty: this.dirty,
      structureDirty: this.structureDirty,
      expectedVersion: (id, confirmed) => this.adoption.expectedVersion(id, confirmed),
      expectedStructureVersion: (kind, id, confirmed) =>
        this.adoption.expectedStructureVersion(kind, id, confirmed),
      settled: (id) => this.adoption.forget(id),
      settledStructure: (kind, id) => this.adoption.forgetStructure(kind, id),
      limit: MAX_BATCH_OPERATIONS,
    });

    const local = this.currentSettings();
    if (this.settingsDirty && operations.length < MAX_BATCH_OPERATIONS) {
      this.settingsDirty = false;
      const changes = local ? settingsChanges(this.server.settings, local) : {};
      if (Object.keys(changes).length > 0) {
        operations.push({
          type: 'UPDATE_MAP',
          expectedVersion: this.adoption.expectedSettingsVersion(this.server.settings.version),
          payload: { changes },
        });
      } else {
        this.adoption.forgetSettings();
      }
    }
    if (operations.length === 0) this.settleLeftovers();
    return operations.length > 0 ? this.batchOf(operations, null) : null;
  }

  /**
   * Nothing could be sent, yet changes are left (waiting for a cascade of an operation that was not sent, e.g.
   * reverted): the server state of those objects is taken, so the editor matches what is stored.
   */
  private settleLeftovers(): void {
    const ids = [...this.dirty];
    const structure = noStructureIds();
    for (const kind of STRUCTURE_KINDS) structure[kind] = [...this.structureDirty[kind]];
    if (ids.length === 0 && STRUCTURE_KINDS.every((kind) => structure[kind].length === 0)) return;
    this.revert(ids, false, structure);
  }

  /** Returns false when sending must stop until a retry. */
  private async send(batch: PendingBatch): Promise<boolean> {
    let result: MindMapOperationResult;
    try {
      result = await this.options.api.apply(batch.request);
    } catch (error) {
      return this.failed(batch, error);
    }
    this.retryAttempt = 0;
    this.pending = null;
    await this.commit(batch, result);
    return true;
  }

  private async failed(batch: PendingBatch, error: unknown): Promise<boolean> {
    const conflicts = mindMapConflictsOf(error);
    if (conflicts) {
      this.pending = null;
      this.retryAttempt = 0;
      this.resolveConflicts(batch, conflicts);
      await this.pull();
      return true;
    }
    const refused = isRequestRefused(error);
    if (refused || isRetryable(error)) {
      this.retryAttempt += 1;
      if (refused) this.status('error', REQUEST_REFUSED_MESSAGE);
      else this.status('retrying', 'Connection problem — retrying…');
      this.clearTimer();
      if (!this.stopped) {
        this.timer = setTimeout(
          () => {
            this.timer = null;
            void this.flush();
          },
          retryDelay(this.retryAttempt - 1),
        );
      }
      return false;
    }
    this.pending = null;
    this.retryAttempt = 0;
    if (isBoardRejection(error)) {
      if (batch.adopted) {
        // Lost access: no adopted queue can be saved.
        this.notice = { status: 'error', message: ACCESS_LOST_MESSAGE };
        await this.adoption.discardAll();
        this.pieces.splice(0, this.pieces.length, ...this.pieces.filter((p) => !p.adopted));
      } else {
        this.revert(batch.ids, batch.settings, batch.structure);
        const message = error instanceof Error ? error.message : 'unknown error';
        this.notice = {
          status: 'error',
          message: `Some changes could not be saved and were undone: ${message}`,
        };
      }
      return true;
    }
    // One of the operations was rejected: send the batch in halves until it is isolated (order is kept).
    const operations = batch.request.operations;
    if (operations.length > 1) {
      this.pieces.unshift(...halves(operations).map((half) => this.batchOf(half, batch.adopted)));
      return true;
    }
    const [operation] = operations;
    if (
      operation?.type === 'ADD_TOPIC' &&
      error instanceof ApiError &&
      error.reason === 'TOPIC_EXISTS' &&
      (await this.recoverExisting(batch, operation))
    )
      return true;
    if (operation) {
      if (error instanceof ApiError && error.reason === 'ASSET_NOT_USABLE')
        this.imageRejected = true;
      this.reject(batch, operation);
    }
    return true;
  }

  /**
   * An added topic already exists on the server (e.g. an adopted topic that was saved, or deleted by someone else,
   * meanwhile): learn its server state from the journal, so that the next batch restores or updates it instead.
   */
  private async recoverExisting(
    batch: PendingBatch,
    operation: Extract<MindMapOperation, { type: 'ADD_TOPIC' }>,
  ): Promise<boolean> {
    const state = await findServerState(this.options.api, this.options.boardId, operation.topicId);
    if (!state) return false;
    this.server.remember(state);
    this.server.unstash(state.id);
    if (batch.adopted) {
      // The editor does not hold the adopted topic yet.
      const { parentId, orderKey, side, title } = operation.payload;
      const local = { ...state, parentId, orderKey, side, title, deletedAt: null };
      if (!this.frozen) this.options.restoreLocal(new Map([[state.id, local]]), undefined);
    } else {
      this.dirty.add(state.id);
    }
    return true;
  }

  /**
   * Drops an operation the server rejected on its own; its title is reported when the run ends — and so is a newer
   * local title of the topic (typed while the batch was in flight), which the revert drops as well.
   */
  private reject(batch: PendingBatch, operation: MindMapOperation): void {
    const id = 'topicId' in operation ? operation.topicId : null;
    const local = id ? this.currentTopics()[id] : undefined;
    const title = rejectedTitle(operation, local);
    this.rejected.push(title);
    if (!batch.adopted && id && local) {
      const confirmed = this.server.get(id);
      if (local.title !== title && local.title !== confirmed?.title)
        this.rejected.push(local.title);
    }
    if (id) this.adoption.forget(id);
    const target = structureTargetOf(operation);
    if (target) this.adoption.forgetStructure(target.kind, target.id);
    if (!batch.adopted)
      this.revert(
        topicIdsOf([operation]),
        operation.type === 'UPDATE_MAP',
        structureIdsOf([operation]),
      );
  }

  private async commit(batch: PendingBatch, result: MindMapOperationResult): Promise<void> {
    // Revisions committed by others in between are pulled (the commit result carries only this batch).
    const gap = BigInt(result.revision) !== BigInt(this.revision) + 1n;
    if (!gap) this.revision = newer(this.revision, result.revision);
    const authoritative: MindMapTopic[] = [];
    const acknowledged: MindMapTopic[] = [];
    for (const topic of result.topics) {
      const known = this.server.known(topic.id);
      // A duplicate (re-sent batch) reports states that may be older than the snapshot loaded since.
      if (known && known.version > topic.version) continue;
      this.server.remember(topic);
      // Topics edited again while the batch was in flight keep the local content.
      (this.dirty.has(topic.id) ? acknowledged : authoritative).push(topic);
    }
    for (const id of batch.ids) this.adoption.forget(id);
    const structureAuthoritative = emptyStructureUpdate();
    const structureAcknowledged = emptyStructureUpdate();
    for (const kind of STRUCTURE_KINDS) {
      const records = this.records(kind);
      for (const item of (result[kind] ?? []) as readonly StructureObject<StructureKind>[]) {
        const known = records.known(item.id);
        if (known && known.version > item.version) continue;
        records.remember(item);
        const edited = this.structureDirty[kind].has(item.id);
        pushUpdate(edited ? structureAcknowledged : structureAuthoritative, kind, item);
      }
      for (const id of batch.structure[kind]) this.adoption.forgetStructure(kind, id);
    }
    let settingsAuthoritative: MindMapSettings | undefined;
    let settingsAcknowledged: MindMapSettings | undefined;
    if (batch.settings) this.adoption.forgetSettings();
    if (result.settings && result.settings.version >= this.server.settings.version) {
      this.server.settings = result.settings;
      if (this.settingsDirty) settingsAcknowledged = result.settings;
      else settingsAuthoritative = result.settings;
    }
    if (!this.frozen) {
      this.applyToEditor({
        topics: authoritative,
        settings: settingsAuthoritative,
        structure: structureAuthoritative,
      });
      const ack = { topics: acknowledged, settings: settingsAcknowledged };
      if (hasUpdate({ ...ack, structure: structureAcknowledged }))
        this.options.acknowledge(acknowledged, settingsAcknowledged, structureAcknowledged);
      this.applyResolutions(batch, result);
    }
    if (gap) {
      await this.pulling;
      await this.pull();
      this.revision = newer(this.revision, result.revision);
    }
    if (!this.frozen) this.options.onRevision?.(this.revision);
  }

  /**
   * The server placed topics elsewhere than asked (parent deleted → re-attached, move would create a cycle →
   * rejected). Topics edited again in flight only had their metadata acknowledged: take the server placement too,
   * unless the user moved them again meanwhile. A relationship the server dropped (an endpoint was deleted meanwhile)
   * takes its server state silently. Normalised ranges came with the result (`RANGE_NORMALISED` needs nothing more).
   */
  private applyResolutions(batch: PendingBatch, result: MindMapOperationResult): void {
    const current = this.currentTopics();
    const placed: MindMapTopic[] = [];
    const dropped = emptyStructureUpdate();
    const now = new Date().toISOString();
    for (const resolution of result.resolutions) {
      if (resolution.kind === 'RELATIONSHIP_DROPPED') {
        const id = resolution.relationshipId;
        this.structureDirty.relationships.delete(id);
        this.adoption.forgetStructure('relationships', id);
        const known = this.server.structure.relationships.known(id);
        const local = this.currentStructure().relationships[id];
        if (known) pushUpdate(dropped, 'relationships', known);
        else if (local) pushUpdate(dropped, 'relationships', { ...local, deletedAt: now });
        continue;
      }
      if (!('topicId' in resolution)) continue;
      const { topicId } = resolution;
      const server = this.server.get(topicId);
      const local = current[topicId];
      if (!server || !local || !this.dirty.has(topicId)) continue;
      const requested = requestedParent(batch.request.operations, topicId);
      if (requested !== undefined && local.parentId !== requested) continue;
      const { parentId, orderKey, side, version, updatedBy, updatedAt } = server;
      placed.push({ ...local, parentId, orderKey, side, version, updatedBy, updatedAt });
    }
    this.applyToEditor({ topics: placed, settings: undefined, structure: dropped });
  }

  /** Takes the server state of conflicting targets, drops the local change to them and re-sends the rest. */
  private resolveConflicts(batch: PendingBatch, conflicts: readonly MindMapConflict[]): void {
    const conflicting = new Set(conflicts.filter((c) => c.target === 'TOPIC').map((c) => c.id));
    const map = conflicts.find((c) => c.target === 'MAP');
    const current = this.currentTopics();
    const lost: string[] = [];

    const out: MindMapTopic[] = [];
    const now = new Date().toISOString();
    const structure = emptyStructureUpdate();
    const conflictingStructure = this.takeStructureConflicts(conflicts, structure, now);
    for (const conflict of conflicts) {
      if (conflict.target !== 'TOPIC') continue;
      const { id, current: server } = conflict;
      const mine = this.lostTitle(batch, id, current[id]);
      if (mine !== undefined && mine !== server?.title) lost.push(mine);
      this.dirty.delete(id);
      this.adoption.forget(id);
      this.server.unstash(id);
      if (server) {
        this.server.remember(server);
        out.push(server);
      } else {
        // The topic does not exist on the server.
        const known = this.server.get(id) ?? current[id];
        this.server.forget(id);
        if (known) out.push({ ...known, deletedAt: now });
      }
    }
    let settings: MindMapSettings | undefined;
    if (map?.target === 'MAP' && map.current) {
      this.settingsDirty = false;
      this.adoption.forgetSettings();
      this.server.takeSettings(map.current);
      settings = map.current;
    }

    if (batch.adopted) {
      // The editor does not hold an adopted batch: send its compatible rest as a new batch.
      const rest = batch.request.operations.filter((op) => {
        const target = structureTargetOf(op);
        if (target) return !conflictingStructure[target.kind].has(target.id);
        return 'topicId' in op ? !conflicting.has(op.topicId) : op.type === 'UPDATE_MAP' && !map;
      });
      if (rest.length > 0) this.pieces.unshift(this.batchOf(rest, batch.adopted));
    } else {
      for (const id of batch.ids) if (!conflicting.has(id)) this.dirty.add(id);
      for (const kind of STRUCTURE_KINDS)
        for (const id of batch.structure[kind])
          if (!conflictingStructure[kind].has(id)) this.structureDirty[kind].add(id);
      if (batch.settings && !map) this.settingsDirty = true;
    }
    this.resyncAround(conflicting, structure, out, now);
    this.applyToEditor({ topics: out, settings, structure });
    this.notice = { status: 'saved', message: CONFLICT_MESSAGE };
    if (!this.frozen)
      this.options.onConflict(CONFLICT_MESSAGE, lost.length > 0 ? lost.join('\n') : undefined);
  }

  /**
   * The title the user loses with a conflicting topic: the local title when this session changed it (in the batch or
   * since), otherwise the title an adopted batch tried to set.
   */
  private lostTitle(
    batch: PendingBatch,
    id: string,
    local: MindMapTopic | undefined,
  ): string | undefined {
    const base = this.server.known(id);
    if (local && base && local.title !== base.title) return local.title;
    if (!batch.adopted) return undefined;
    for (const op of batch.request.operations)
      if (op.type === 'UPDATE_TOPIC' && op.topicId === id) return op.payload.changes.title;
    return undefined;
  }

  /**
   * Conflicting relationships, boundaries and summaries take their server state (or disappear when they do not exist
   * there); their local changes are dropped. Returns their ids.
   */
  private takeStructureConflicts(
    conflicts: readonly MindMapConflict[],
    update: MutableUpdate,
    now: string,
  ): StructureSets {
    const kinds = {
      RELATIONSHIP: 'relationships',
      BOUNDARY: 'boundaries',
      SUMMARY: 'summaries',
    } as const;
    const ids = {
      relationships: new Set<string>(),
      boundaries: new Set<string>(),
      summaries: new Set<string>(),
    };
    for (const conflict of conflicts) {
      if (conflict.target === 'TOPIC' || conflict.target === 'MAP') continue;
      const kind = kinds[conflict.target];
      const { id } = conflict;
      const server = conflict.current;
      const records = this.records(kind);
      ids[kind].add(id);
      this.structureDirty[kind].delete(id);
      this.adoption.forgetStructure(kind, id);
      records.unstash(id);
      if (server) {
        records.remember(server);
        pushUpdate(update, kind, server);
      } else {
        const known = records.get(id) ?? this.currentStructure()[kind][id];
        records.forget(id);
        if (known) pushUpdate(update, kind, { ...known, deletedAt: now });
      }
    }
    return ids;
  }

  /**
   * Restores the confirmed state of topics, structure objects (and settings) whose changes the server rejected, with
   * the structure the store derived from the reverted topics (`resyncAround`).
   */
  private revert(
    ids: readonly string[],
    settings: boolean,
    structure: StructureIds = noStructureIds(),
  ): void {
    const out: MindMapTopic[] = [];
    const update = emptyStructureUpdate();
    const now = new Date().toISOString();
    const current = this.currentTopics();
    for (const id of ids) {
      this.dirty.delete(id);
      const confirmed = this.server.get(id);
      if (confirmed) out.push(confirmed);
      else if (current[id]) out.push({ ...current[id], deletedAt: now });
    }
    const local = this.currentStructure();
    for (const kind of STRUCTURE_KINDS) {
      for (const id of structure[kind]) {
        this.structureDirty[kind].delete(id);
        const confirmed = this.records(kind).get(id);
        const mine = local[kind][id];
        if (confirmed) pushUpdate(update, kind, confirmed);
        else if (mine) pushUpdate(update, kind, { ...mine, deletedAt: now });
      }
    }
    this.resyncAround(new Set(ids), update, out, now);
    if (settings) this.settingsDirty = false;
    this.applyToEditor({
      topics: out,
      settings: settings ? this.server.settings : undefined,
      structure: update,
    });
  }

  /**
   * Topics that take their server state (reverted, conflicting) take back the structure the store derived from their
   * local changes: relationships touching them, ranges of their parents and their summaries — those without changes of
   * their own get the server state. A summary coming back brings back its summary topic.
   */
  private resyncAround(
    topicIds: ReadonlySet<string>,
    update: MutableUpdate,
    out: MindMapTopic[],
    now: string,
  ): void {
    if (topicIds.size === 0) return;
    const current = this.currentTopics();
    const local = this.currentStructure();
    const parents = new Set(topicIds);
    for (const id of topicIds)
      for (const topic of [this.server.get(id), current[id]])
        if (topic?.parentId) parents.add(topic.parentId);
    const related = (object: StructureObject<StructureKind>): boolean =>
      'fromTopicId' in object
        ? topicIds.has(object.fromTopicId) || topicIds.has(object.toTopicId)
        : parents.has(object.parentTopicId) ||
          ('topicId' in object && topicIds.has(object.topicId));
    const taken = new Set(
      STRUCTURE_KINDS.flatMap((kind) => update[kind].map((o) => `${kind}:${o.id}`)),
    );
    for (const kind of STRUCTURE_KINDS) {
      const records = this.records(kind);
      const mine = local[kind] as Readonly<Record<string, StructureObject<StructureKind>>>;
      const candidates = new Set([...Object.keys(mine), ...records.liveIds()]);
      for (const id of candidates) {
        if (this.structureDirty[kind].has(id) || taken.has(`${kind}:${id}`)) continue;
        const confirmed = records.get(id);
        const object = confirmed ?? mine[id]!;
        if (!related(object) || sameStructureObject(kind, mine[id], confirmed)) continue;
        pushUpdate(update, kind, confirmed ?? { ...object, deletedAt: now });
        if (kind !== 'summaries' || !confirmed || !('topicId' in confirmed)) continue;
        const topicId = confirmed.topicId;
        const topic = this.server.get(topicId);
        if (topic && !current[topicId]) {
          this.dirty.delete(topicId);
          out.push(topic);
        }
      }
    }
  }

  private async fetchChanges(): Promise<void> {
    try {
      for (;;) {
        const page = await this.options.api.changes(this.options.boardId, this.revision);
        this.applyRemote(page.operations);
        const last = page.operations.at(-1)?.revision;
        if (page.hasMore && last) {
          this.revision = newer(this.revision, last);
          continue;
        }
        this.revision = newer(this.revision, page.revision);
        break;
      }
      if (!this.frozen) this.options.onRevision?.(this.revision);
    } catch {
      // Offline or no longer accessible: the next commit or focus pulls again.
    }
  }

  private busyIds(): Set<string> {
    return new Set([
      ...this.dirty,
      ...(this.pending?.ids ?? []),
      ...this.pieces.flatMap((p) => p.ids),
    ]);
  }

  private structureBusy(): StructureSets {
    const busy = {
      relationships: new Set(this.structureDirty.relationships),
      boundaries: new Set(this.structureDirty.boundaries),
      summaries: new Set(this.structureDirty.summaries),
    };
    for (const batch of [...(this.pending ? [this.pending] : []), ...this.pieces])
      for (const kind of STRUCTURE_KINDS)
        for (const id of batch.structure[kind]) busy[kind].add(id);
    return busy;
  }

  private settingsBusy(): boolean {
    return (
      this.settingsDirty || (this.pending?.settings ?? false) || this.pieces.some((p) => p.settings)
    );
  }

  /** Applies stashed remote states of topics whose local changes have settled. */
  private releaseStash(): void {
    this.applyToEditor(
      this.server.release(this.busyIds(), this.settingsBusy(), this.structureBusy()),
    );
  }

  private applyToEditor(update: EditorUpdate): void {
    if (!this.frozen && hasUpdate(update))
      this.options.applyAuthoritative(update.topics, update.settings, update.structure);
  }

  private status(status: SyncStatus, message: string | null): void {
    if (!this.frozen) this.options.onStatus(status, message);
  }
}
