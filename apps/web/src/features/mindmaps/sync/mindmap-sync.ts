import type {
  CommittedMindMapOperation,
  MindMapConflict,
  MindMapOperation,
  MindMapOperationRequest,
  MindMapOperationResult,
  MindMapSettings,
  MindMapTopic,
} from '@board/contracts';
import { ApiError, type MindMapsApi, mindMapConflictsOf } from '@board/api-client';

import type { SyncStatus } from '~/features/canvas/stores/sync-store';

import type { MindMapQueue, QueueEntry } from './offline-queue';
import { diffTopic } from './topic-diff';

/** Batches stay well below the API limit (200 operations). */
const MAX_BATCH_OPERATIONS = 100;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];
/** Local changes are written to the offline queue after this quiet period. */
const PERSIST_DEBOUNCE_MS = 100;

export const CONFLICT_MESSAGE = 'This map was changed by someone else.';
export const ACCESS_LOST_MESSAGE =
  'Unsaved changes to this map could not be saved because you no longer have access.';

export function adoptionMessage(count: number): string {
  return count === 1
    ? '1 unsaved change from your last session is being saved'
    : `${count} unsaved changes from your last session are being saved`;
}

export type MindMapSyncApi = Pick<MindMapsApi, 'apply' | 'changes'>;
/** A change committed on the server (by anyone): the resulting topic states and settings. */
export type RemoteMindMapChange = Pick<CommittedMindMapOperation, 'topics' | 'settings'>;

export interface MindMapSyncOptions {
  boardId: string;
  userId: string;
  /** Identifies this editor instance in the operation journal and the offline queue. */
  clientId: string;
  /** Snapshot the editor was loaded from. */
  revision: string;
  confirmed: { topics: readonly MindMapTopic[]; settings: MindMapSettings };
  api: MindMapSyncApi;
  /** Persists unsaved work (offline, tab close); omitted: nothing is persisted. */
  queue?: Pick<MindMapQueue, 'save' | 'remove'>;
  /** Current local editor model. */
  topics(): Readonly<Record<string, MindMapTopic>>;
  settings(): MindMapSettings | null;
  /** Replaces local state with server state (soft-deleted topics are removed). */
  applyAuthoritative(topics: readonly MindMapTopic[], settings?: MindMapSettings): void;
  /** Takes over server metadata (versions) of committed topics that were edited again meanwhile. */
  acknowledge(topics: readonly MindMapTopic[], settings?: MindMapSettings): void;
  /** Puts adopted unsaved states back into the editor as a local change (null = deleted). */
  restoreLocal(
    states: ReadonlyMap<string, MindMapTopic | null>,
    settings: MindMapSettings | undefined,
  ): void;
  onStatus(status: SyncStatus, message: string | null): void;
  /** A batch was rejected because others changed the same topics; `lostText` holds the dropped titles. */
  onConflict(message: string, lostText?: string): void;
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
  settings: boolean;
  /** The queue of a previous session this batch comes from. */
  adopted: QueueEntry | null;
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return (
    error.code === 'NETWORK_ERROR' ||
    error.code === 'UNKNOWN_ERROR' ||
    error.code === 'INVALID_RESPONSE' ||
    error.code === 'UNAUTHENTICATED' ||
    error.code === 'RATE_LIMITED' ||
    error.status >= 500
  );
}

const isAccessLost = (error: unknown) =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

function newer(a: string, b: string): string {
  return BigInt(a) >= BigInt(b) ? a : b;
}

const topicIdsOf = (operations: readonly MindMapOperation[]): string[] => [
  ...new Set(operations.flatMap((op) => (op.type === 'UPDATE_MAP' ? [] : [op.topicId]))),
];

const isTopic = (value: MindMapConflict['current']): value is MindMapTopic =>
  value !== null && 'title' in value;

/**
 * Persists local mind map edits as operation batches (spec "Saving model in the editor"), mirroring `CanvasSync`:
 * the editor reports changed topic ids; after a quiet period the difference between the server-confirmed state and
 * the local state becomes one batch, sent one batch at a time. A batch failing for transient reasons is re-sent
 * unchanged (same operation id). A version conflict takes the server state of the conflicting topics, drops the
 * local change to them (reported through `onConflict`) and re-sends the rest. A commit that skips revisions pulls the
 * missed changes. Unsaved work is mirrored to the offline queue; queues of earlier sessions are adopted (`adopt`).
 */
export class MindMapSync {
  private readonly confirmed = new Map<string, MindMapTopic>();
  private confirmedSettings: MindMapSettings;
  /** Last server state of deleted topics, so undo/redo can restore them. */
  private readonly tombstones = new Map<string, MindMapTopic>();
  private readonly dirty = new Set<string>();
  private settingsDirty = false;
  /** Newer server states of topics with unsent or in-flight local changes (applied once those settle). */
  private readonly stash = new Map<string, MindMapTopic>();
  private settingsStash: MindMapSettings | null = null;
  /**
   * Expected versions of adopted changes: the version the user edited in the previous session, so that changes made
   * by others since are reported as conflicts instead of being overwritten.
   */
  private readonly editedVersions = new Map<string, number>();
  private editedSettingsVersion: number | null = null;
  /** Adopted queues still to send (their `inFlight` first), in order. */
  private readonly adopted: { entry: QueueEntry; request: MindMapOperationRequest | null }[] = [];
  private adoptionNotice: string | null = null;
  private revision: string;
  private pending: PendingBatch | null = null;
  private running: Promise<void> | null = null;
  private pulling: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private firstChangeAt: number | null = null;
  private retryAttempt = 0;
  private notice: { status: SyncStatus; message: string } | null = null;
  private frozen: {
    topics: Readonly<Record<string, MindMapTopic>>;
    settings: MindMapSettings | null;
  } | null = null;
  private stopped = false;

  constructor(private readonly options: MindMapSyncOptions) {
    this.revision = options.revision;
    for (const topic of options.confirmed.topics) this.confirmed.set(topic.id, topic);
    this.confirmedSettings = options.confirmed.settings;
  }

  get unsaved(): boolean {
    return this.hasLocalWork() || this.adopted.length > 0;
  }

  get baseRevision(): string {
    return this.revision;
  }

  /** Called with the ids of locally changed topics (and whether the settings changed). */
  markChanged(ids: readonly string[], settings = false): void {
    if (this.frozen) return;
    for (const id of ids) this.dirty.add(id);
    if (settings) this.settingsDirty = true;
    this.status('saving', this.adoptionNotice);
    this.schedule();
    this.schedulePersist();
  }

  /**
   * Changes committed on the server (pulled, or later broadcast). Topics with local changes that are not saved yet
   * keep the local state: their next batch is still based on the version the user edited, so the server reports the
   * conflict instead of the change silently overwriting the other user's. Older states are ignored.
   */
  applyRemote(changes: readonly RemoteMindMapChange[]): void {
    const busy = this.busyIds();
    const out: MindMapTopic[] = [];
    let settings: MindMapSettings | undefined;
    for (const change of changes) {
      for (const topic of change.topics) {
        if (!this.isNewer(topic)) continue;
        if (busy.has(topic.id)) this.stash.set(topic.id, topic);
        else this.accept(topic, out);
      }
      const remote = change.settings;
      if (!remote || remote.version <= (this.settingsStash ?? this.confirmedSettings).version)
        continue;
      if (this.settingsBusy()) {
        this.settingsStash = remote;
      } else {
        this.confirmedSettings = remote;
        settings = remote;
      }
    }
    this.applyToEditor(out, settings);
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
    let count = 0;
    for (const entry of entries) {
      this.adopted.push({ entry, request: entry.inFlight });
      count +=
        (entry.inFlight?.operations.length ?? 0) +
        Object.keys(entry.dirty).length +
        (entry.settings ? 1 : 0);
    }
    this.adoptionNotice = adoptionMessage(count);
    this.status('saving', this.adoptionNotice);
    return this.flush();
  }

  /** Sends everything now; resolves when nothing is left to send (or sending must wait for a retry). */
  flush(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.clearTimer();
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Writes the unsaved work to the offline queue now (removes the queue when everything is saved). */
  persist(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    const queue = this.options.queue;
    if (!queue) return Promise.resolve();
    const key = this.queueKey();
    const write = this.hasLocalWork() ? queue.save(this.queueEntry()) : queue.remove(key);
    return write.catch(() => undefined);
  }

  /**
   * Stops reporting to the editor (it is being torn down), sends what is left based on the editor state at this
   * moment, and stops: what could not be sent stays in the offline queue for the next session.
   */
  async dispose(): Promise<void> {
    this.frozen = { topics: { ...this.options.topics() }, settings: this.options.settings() };
    await this.flush();
    this.stopped = true;
    this.clearTimer();
    await this.persist();
  }

  private hasLocalWork(): boolean {
    return this.dirty.size > 0 || this.settingsDirty || this.pending !== null;
  }

  private schedule(): void {
    // While waiting to retry, the retry timer decides when to send.
    if (this.retryAttempt > 0 && this.timer) return;
    const now = Date.now();
    this.firstChangeAt ??= now;
    const { debounceMs = 500, maxDelayMs = 3_000 } = this.options;
    const delay = Math.max(0, Math.min(debounceMs, this.firstChangeAt + maxDelayMs - now));
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  private schedulePersist(): void {
    if (!this.options.queue) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persist();
    }, PERSIST_DEBOUNCE_MS);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    this.firstChangeAt = null;
    for (;;) {
      if (!this.pending) {
        const next = this.adopted.shift();
        if (next && !next.request) {
          await this.finishAdoption(next.entry);
          continue;
        }
        this.pending = next?.request
          ? {
              request: next.request,
              ids: topicIdsOf(next.request.operations),
              settings: next.request.operations.some((op) => op.type === 'UPDATE_MAP'),
              adopted: next.entry,
            }
          : this.nextBatch();
        if (!this.pending) break;
        // Durable before it is sent: a closed tab re-sends it with the same operation id.
        await this.persist();
      }
      this.status(this.retryAttempt > 0 ? 'retrying' : 'saving', this.adoptionNotice);
      const sent = await this.send(this.pending);
      this.releaseStash();
      if (!sent) return;
    }
    this.releaseStash();
    this.adoptionNotice = null;
    const notice = this.notice;
    this.notice = null;
    this.status(notice?.status ?? 'saved', notice?.message ?? null);
    await this.persist();
  }

  private currentTopics(): Readonly<Record<string, MindMapTopic>> {
    return this.frozen?.topics ?? this.options.topics();
  }

  private currentSettings(): MindMapSettings | null {
    return this.frozen ? this.frozen.settings : this.options.settings();
  }

  private nextBatch(): PendingBatch | null {
    const current = this.currentTopics();
    // Parents before children (adds, restores and moves under new topics need their parent), deletions last.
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
    const ids = [...this.dirty].sort((a, b) => rank(a) - rank(b));
    // Only the topmost deletion is sent: the server deletes the subtree and reports it in the result.
    const removed = new Set(ids.filter((id) => !current[id] && this.confirmed.has(id)));
    const implied = (id: string) => {
      const base = this.confirmed.get(id);
      return !!base && !current[id] && base.parentId !== null && removed.has(base.parentId);
    };

    const operations: MindMapOperation[] = [];
    const batchIds: string[] = [];
    for (const id of ids) {
      if (implied(id)) continue;
      const confirmed = this.confirmed.get(id);
      const edited = this.editedVersions.get(id);
      const base =
        confirmed && edited !== undefined ? { ...confirmed, version: edited } : confirmed;
      const diff = diffTopic(base, current[id], this.tombstones.get(id));
      if (!diff) {
        this.dirty.delete(id);
        this.editedVersions.delete(id);
        continue;
      }
      if (operations.length >= MAX_BATCH_OPERATIONS) break;
      operations.push(diff.operation);
      batchIds.push(id);
      if (!diff.partial) this.dirty.delete(id);
    }

    let settings = false;
    const local = this.currentSettings();
    if (this.settingsDirty && operations.length < MAX_BATCH_OPERATIONS) {
      this.settingsDirty = false;
      if (local && local.layout !== this.confirmedSettings.layout) {
        operations.push({
          type: 'UPDATE_MAP',
          expectedVersion: this.editedSettingsVersion ?? this.confirmedSettings.version,
          payload: { changes: { layout: local.layout } },
        });
        settings = true;
      } else {
        this.editedSettingsVersion = null;
      }
    }

    if (operations.length === 0) return null;
    return {
      ids: batchIds,
      settings,
      adopted: null,
      request: {
        operationId: crypto.randomUUID(),
        boardId: this.options.boardId,
        clientId: this.options.clientId,
        baseRevision: this.revision,
        operations,
      },
    };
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
    if (isRetryable(error)) {
      const delay = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)]!;
      this.retryAttempt += 1;
      this.status('retrying', 'Connection problem — retrying…');
      this.clearTimer();
      if (!this.stopped) {
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, delay);
      }
      return false;
    }
    this.pending = null;
    this.retryAttempt = 0;
    if (batch.adopted && isAccessLost(error)) {
      // Lost access: this queue and the other adopted ones cannot be saved.
      this.notice = { status: 'error', message: ACCESS_LOST_MESSAGE };
      for (const entry of [batch.adopted, ...this.adopted.splice(0).map((a) => a.entry)])
        await this.removeQueue(entry);
      return true;
    }
    const message = error instanceof Error ? error.message : 'unknown error';
    if (batch.adopted) {
      this.notice = {
        status: 'error',
        message: `Some unsaved changes could not be saved: ${message}`,
      };
      await this.finishAdoption(batch.adopted);
      return true;
    }
    this.revert(batch);
    this.notice = {
      status: 'error',
      message: `Some changes could not be saved and were undone: ${message}`,
    };
    return true;
  }

  private async commit(batch: PendingBatch, result: MindMapOperationResult): Promise<void> {
    // Revisions committed by others in between are pulled (the commit result carries only this batch).
    const gap = BigInt(result.revision) !== BigInt(this.revision) + 1n;
    if (!gap) this.revision = newer(this.revision, result.revision);
    const authoritative: MindMapTopic[] = [];
    const acknowledged: MindMapTopic[] = [];
    for (const topic of result.topics) {
      const known = this.confirmed.get(topic.id) ?? this.tombstones.get(topic.id);
      // A duplicate (re-sent batch) reports states that may be older than the snapshot loaded since.
      if (known && known.version > topic.version) continue;
      this.remember(topic);
      // Topics edited again while the batch was in flight keep the local content.
      (this.dirty.has(topic.id) ? acknowledged : authoritative).push(topic);
    }
    for (const id of batch.ids) this.editedVersions.delete(id);
    let settingsAuthoritative: MindMapSettings | undefined;
    let settingsAcknowledged: MindMapSettings | undefined;
    if (batch.settings) this.editedSettingsVersion = null;
    if (result.settings && result.settings.version >= this.confirmedSettings.version) {
      this.confirmedSettings = result.settings;
      if (this.settingsDirty) settingsAcknowledged = result.settings;
      else settingsAuthoritative = result.settings;
    }
    if (!this.frozen) {
      if (authoritative.length > 0 || settingsAuthoritative)
        this.options.applyAuthoritative(authoritative, settingsAuthoritative);
      if (acknowledged.length > 0 || settingsAcknowledged)
        this.options.acknowledge(acknowledged, settingsAcknowledged);
    }
    if (batch.adopted) await this.finishAdoption(batch.adopted);
    if (gap) {
      await this.pulling;
      await this.pull();
      this.revision = newer(this.revision, result.revision);
    }
    if (!this.frozen) this.options.onRevision?.(this.revision);
  }

  /** Takes the server state of conflicting targets, drops the local change to them and re-sends the rest. */
  private resolveConflicts(batch: PendingBatch, conflicts: readonly MindMapConflict[]): void {
    const conflicting = new Set(conflicts.filter((c) => c.target === 'TOPIC').map((c) => c.id));
    const map = conflicts.find((c) => c.target === 'MAP');
    const lost = batch.request.operations.flatMap((op) =>
      op.type === 'UPDATE_TOPIC' &&
      conflicting.has(op.topicId) &&
      op.payload.changes.title !== undefined
        ? [op.payload.changes.title]
        : [],
    );

    const out: MindMapTopic[] = [];
    const now = new Date().toISOString();
    for (const { target, id, current } of conflicts) {
      if (target !== 'TOPIC') continue;
      this.dirty.delete(id);
      this.editedVersions.delete(id);
      this.stash.delete(id);
      if (isTopic(current)) {
        this.remember(current);
        out.push(current);
      } else {
        // The topic does not exist on the server.
        const known = this.confirmed.get(id) ?? this.currentTopics()[id];
        this.confirmed.delete(id);
        if (known) out.push({ ...known, deletedAt: now });
      }
    }
    let settings: MindMapSettings | undefined;
    if (map?.current && !isTopic(map.current)) {
      this.settingsDirty = false;
      this.settingsStash = null;
      this.editedSettingsVersion = null;
      this.confirmedSettings = map.current;
      settings = map.current;
    }

    if (batch.adopted) {
      // The local editor does not hold an adopted batch: send its compatible rest as a new batch.
      const rest = batch.request.operations.filter((op) =>
        op.type === 'UPDATE_MAP' ? !map : !conflicting.has(op.topicId),
      );
      this.adopted.unshift({
        entry: batch.adopted,
        request:
          rest.length > 0
            ? {
                ...batch.request,
                operationId: crypto.randomUUID(),
                baseRevision: this.revision,
                operations: rest,
              }
            : null,
      });
    } else {
      for (const id of batch.ids) if (!conflicting.has(id)) this.dirty.add(id);
      if (batch.settings && !map) this.settingsDirty = true;
    }
    this.applyToEditor(out, settings);
    this.notice = { status: 'saved', message: CONFLICT_MESSAGE };
    if (!this.frozen)
      this.options.onConflict(CONFLICT_MESSAGE, lost.length > 0 ? lost.join('\n') : undefined);
  }

  /** Restores the confirmed state of topics whose changes the server rejected. */
  private revert(batch: PendingBatch): void {
    const out: MindMapTopic[] = [];
    const now = new Date().toISOString();
    const current = this.currentTopics();
    for (const id of batch.ids) {
      this.dirty.delete(id);
      const confirmed = this.confirmed.get(id);
      if (confirmed) out.push(confirmed);
      else if (current[id]) out.push({ ...current[id], deletedAt: now });
    }
    if (batch.settings) this.settingsDirty = false;
    this.applyToEditor(out, batch.settings ? this.confirmedSettings : undefined);
  }

  /** Puts the unsaved states of an adopted queue into the editor, then drops the queue (now part of this one). */
  private async finishAdoption(entry: QueueEntry): Promise<void> {
    const sent = new Set(entry.inFlight ? topicIdsOf(entry.inFlight.operations) : []);
    const states = new Map<string, MindMapTopic | null>();
    for (const [id, topic] of Object.entries(entry.dirty)) {
      states.set(id, topic);
      const confirmed = this.confirmed.get(id);
      if (topic && confirmed && !sent.has(id) && confirmed.version > topic.version)
        this.editedVersions.set(id, topic.version);
    }
    if (entry.settings && entry.settings.version < this.confirmedSettings.version)
      this.editedSettingsVersion = entry.settings.version;
    if (!this.frozen && (states.size > 0 || entry.settings))
      this.options.restoreLocal(states, entry.settings);
    await this.persist();
    await this.removeQueue(entry);
  }

  private async removeQueue(entry: QueueEntry): Promise<void> {
    const { boardId, userId, clientId } = entry;
    await this.options.queue?.remove({ boardId, userId, clientId }).catch(() => undefined);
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

  private queueKey() {
    const { boardId, userId, clientId } = this.options;
    return { boardId, userId, clientId };
  }

  private queueEntry(): QueueEntry {
    const current = this.currentTopics();
    const settings = this.currentSettings();
    return {
      ...this.queueKey(),
      inFlight: this.pending?.request ?? null,
      dirty: Object.fromEntries([...this.dirty].map((id) => [id, current[id] ?? null])),
      ...(this.settingsDirty && settings ? { settings } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  private busyIds(): Set<string> {
    return new Set([...this.dirty, ...(this.pending?.ids ?? [])]);
  }

  private settingsBusy(): boolean {
    return this.settingsDirty || (this.pending?.settings ?? false);
  }

  private isNewer(topic: MindMapTopic): boolean {
    const known =
      this.stash.get(topic.id) ?? this.confirmed.get(topic.id) ?? this.tombstones.get(topic.id);
    return !known || topic.version > known.version;
  }

  private remember(topic: MindMapTopic): void {
    if (topic.deletedAt) {
      this.confirmed.delete(topic.id);
      this.tombstones.set(topic.id, topic);
    } else {
      this.confirmed.set(topic.id, topic);
      this.tombstones.delete(topic.id);
    }
  }

  private accept(topic: MindMapTopic, out: MindMapTopic[]): void {
    this.stash.delete(topic.id);
    this.remember(topic);
    out.push(topic);
  }

  /** Applies stashed remote states of topics whose local changes have settled. */
  private releaseStash(): void {
    const busy = this.busyIds();
    const out: MindMapTopic[] = [];
    for (const [id, topic] of [...this.stash]) {
      if (busy.has(id)) continue;
      const confirmed = this.confirmed.get(id);
      if (confirmed && topic.version <= confirmed.version) this.stash.delete(id);
      else this.accept(topic, out);
    }
    let settings: MindMapSettings | undefined;
    if (this.settingsStash && !this.settingsBusy()) {
      if (this.settingsStash.version > this.confirmedSettings.version) {
        this.confirmedSettings = this.settingsStash;
        settings = this.settingsStash;
      }
      this.settingsStash = null;
    }
    this.applyToEditor(out, settings);
  }

  private applyToEditor(topics: MindMapTopic[], settings: MindMapSettings | undefined): void {
    if (!this.frozen && (topics.length > 0 || settings))
      this.options.applyAuthoritative(topics, settings);
  }

  private status(status: SyncStatus, message: string | null): void {
    if (!this.frozen) this.options.onStatus(status, message);
  }
}
