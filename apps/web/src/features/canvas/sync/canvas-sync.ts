import type {
  BoardOperationRequest,
  BoardOperationResult,
  CanvasElement,
  ElementOperation,
} from '@board/contracts';
import { ApiError, canvasConflictsOf } from '@board/api-client';

import { isAttachedTo } from '../model/connectors';
import type { SyncStatus } from '../stores/sync-store';
import { diffElement } from './operation-diff';

/** Batches stay well below the API limits (200 operations, 2 MB). */
const MAX_BATCH_OPERATIONS = 100;
const MAX_BATCH_BYTES = 1_000_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export interface CanvasSyncOptions {
  boardId: string;
  /** Identifies this editor instance in the operation journal. */
  clientId: string;
  /** Snapshot the editor was loaded from. */
  revision: string;
  confirmed: readonly CanvasElement[];
  api: { apply(batch: BoardOperationRequest): Promise<BoardOperationResult> };
  /** Current local editor model. */
  elements(): Readonly<Record<string, CanvasElement>>;
  /** Replaces local state with server state (conflicts, rejected batches). */
  applyAuthoritative(elements: readonly CanvasElement[], removedIds: readonly string[]): void;
  /** Takes over server metadata (versions) of committed elements. */
  acknowledge(elements: readonly CanvasElement[]): void;
  onStatus(status: SyncStatus, message: string | null): void;
  onRevision?(revision: string): void;
  /** Quiet period after the last change before saving (autosave). */
  debounceMs?: number;
  /** Continuous editing is still saved at least this often. */
  maxDelayMs?: number;
}

interface PendingBatch {
  request: BoardOperationRequest;
  ids: string[];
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

function newer(a: string, b: string): string {
  return BigInt(a) >= BigInt(b) ? a : b;
}

/**
 * Persists local edits as board operations (spec 11 "Real-Time Operation Flow" steps 2–3): autosave through the
 * given transport (WebSocket, REST while disconnected — see `connectBoardSession`).
 *
 * The editor reports changed element ids; after a quiet period the difference between the server-confirmed state and
 * the local state becomes one batch with a fresh operation id, sent one batch at a time. A batch that fails for
 * transient reasons is re-sent unchanged (same operation id — the server applies it once). A version conflict
 * replaces the conflicting elements with the server state and re-sends the rest; a rejected batch is reverted.
 */
export class CanvasSync {
  private readonly confirmed = new Map<string, CanvasElement>();
  private readonly dirty = new Set<string>();
  private revision: string;
  private pending: PendingBatch | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChangeAt: number | null = null;
  private retryAttempt = 0;
  private notice: { status: SyncStatus; message: string } | null = null;
  private frozen: Readonly<Record<string, CanvasElement>> | null = null;
  /** Newer server states of elements that have unsent or in-flight local changes (applied once those settle). */
  private readonly stash = new Map<string, CanvasElement>();
  /** Last server state of deleted elements, so undo/redo can restore them. */
  private readonly tombstones = new Map<string, CanvasElement>();

  constructor(private readonly options: CanvasSyncOptions) {
    this.revision = options.revision;
    for (const element of options.confirmed) this.confirmed.set(element.id, element);
  }

  get unsaved(): boolean {
    return this.dirty.size > 0 || this.pending !== null;
  }

  get baseRevision(): string {
    return this.revision;
  }

  /** The board moved on (remote commits): later batches are based on this revision. */
  setRevision(revision: string): void {
    this.revision = newer(this.revision, revision);
  }

  /**
   * Elements committed by other clients (spec 11 step 18). Elements with local changes that are not saved yet keep the
   * local state: their next batch is still based on the version the user edited, so the server reports the conflict
   * instead of the change silently overwriting the other user's (ADR-009). Older states are ignored.
   */
  applyRemote(elements: readonly CanvasElement[]): void {
    const busy = this.busyIds();
    const live: CanvasElement[] = [];
    const removed: string[] = [];
    for (const element of elements) {
      if (!this.isNewer(element)) continue;
      if (busy.has(element.id)) this.stash.set(element.id, element);
      else this.accept(element, live, removed);
    }
    this.applyToEditor(live, removed);
  }

  /**
   * Snapshot fallback (spec 11 "Reconnection"): replaces the confirmed state with a complete snapshot when missed
   * operations cannot be replayed. Local changes not saved yet are kept and reconciled by the server.
   */
  resetFromSnapshot(snapshot: { revision: string; elements: readonly CanvasElement[] }): void {
    this.revision = newer(this.revision, snapshot.revision);
    const present = new Set(snapshot.elements.map((e) => e.id));
    const busy = this.busyIds();
    const removed: string[] = [];
    for (const id of [...this.confirmed.keys()]) {
      if (present.has(id) || busy.has(id)) continue;
      this.confirmed.delete(id);
      this.stash.delete(id);
      removed.push(id);
    }
    this.applyToEditor([], removed);
    this.applyRemote(snapshot.elements);
  }

  /** Called with the ids of locally changed elements. */
  markChanged(ids: readonly string[]): void {
    if (this.frozen) return;
    for (const id of ids) this.dirty.add(id);
    this.status('saving', null);
    this.schedule();
  }

  /** Sends everything now; resolves when nothing is left to send (or sending must wait for a retry). */
  flush(): Promise<void> {
    this.clearTimer();
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Stops reporting to the editor (it is being torn down) and sends what is left, based on the editor state at this
   * moment.
   */
  dispose(): Promise<void> {
    this.frozen = { ...this.options.elements() };
    return this.flush();
  }

  private schedule(): void {
    // While waiting to retry, the retry timer decides when to send.
    if (this.retryAttempt > 0 && this.timer) return;
    const now = Date.now();
    this.firstChangeAt ??= now;
    const { debounceMs = 500, maxDelayMs = 2_000 } = this.options;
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
      this.pending ??= this.nextBatch();
      if (!this.pending) break;
      this.status(this.retryAttempt > 0 ? 'retrying' : 'saving', null);
      const sent = await this.send(this.pending);
      this.releaseStash();
      if (!sent) return;
    }
    this.releaseStash();
    const notice = this.notice;
    this.notice = null;
    this.status(notice?.status ?? 'saved', notice?.message ?? null);
  }

  private currentElements(): Readonly<Record<string, CanvasElement>> {
    return this.frozen ?? this.options.elements();
  }

  private nextBatch(): PendingBatch | null {
    const current = this.currentElements();
    // When changes do not fit one batch: new or changed containers first (members may reference them), connectors
    // after the elements they attach to, deleted containers last (their deletion cascades on the server to members
    // that are not moved out of them first, e.g. when ungrouping).
    const rank = (id: string) => {
      const element = current[id] ?? this.confirmed.get(id);
      if (element?.type === 'FRAME' || element?.type === 'GROUP') return current[id] ? 0 : 3;
      return element?.type === 'CONNECTOR' ? 2 : 1;
    };
    const ids = [...this.dirty].sort((a, b) => rank(a) - rank(b));
    // Deletions the server derives itself (members of deleted containers, connectors of deleted elements) are not
    // sent: they arrive with the result. Locked members could not be deleted on their own anyway.
    const removed = new Set(ids.filter((id) => !current[id] && this.confirmed.has(id)));
    const implied = (id: string) => {
      const base = this.confirmed.get(id);
      if (!base || current[id]) return false;
      if (base.parentId !== null && removed.has(base.parentId)) return true;
      return base.type === 'CONNECTOR' && isAttachedTo(base, removed);
    };
    const operations: ElementOperation[] = [];
    const batchIds: string[] = [];
    let bytes = 0;
    for (const id of ids) {
      if (implied(id)) continue;
      const diff = diffElement(this.confirmed.get(id), current[id], this.tombstones.get(id));
      if (!diff) {
        this.dirty.delete(id);
        continue;
      }
      const size = JSON.stringify(diff.operation).length;
      if (
        operations.length > 0 &&
        (operations.length >= MAX_BATCH_OPERATIONS || bytes + size > MAX_BATCH_BYTES)
      )
        break;
      operations.push(diff.operation);
      batchIds.push(id);
      bytes += size;
      if (!diff.partial) this.dirty.delete(id);
    }
    if (operations.length === 0) return null;
    return {
      ids: batchIds,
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
    try {
      const result = await this.options.api.apply(batch.request);
      this.retryAttempt = 0;
      this.pending = null;
      this.commit(result);
      return true;
    } catch (error) {
      const conflicts = canvasConflictsOf(error);
      if (conflicts) {
        this.pending = null;
        this.resolveConflicts(batch, conflicts);
        return true;
      }
      if (isRetryable(error)) {
        const delay = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)]!;
        this.retryAttempt += 1;
        this.status('retrying', 'Connection problem — retrying…');
        this.clearTimer();
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, delay);
        return false;
      }
      this.pending = null;
      this.revert(batch.ids);
      this.notice = {
        status: 'error',
        message: `Some changes could not be saved and were undone: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      };
      return true;
    }
  }

  private commit(result: BoardOperationResult): void {
    this.revision = newer(this.revision, result.revision);
    const live: CanvasElement[] = [];
    // Deleted by the server's cascade although still present locally (e.g. a member added by someone else).
    const cascaded: string[] = [];
    const current = this.currentElements();
    for (const element of result.elements) {
      if (element.deletedAt) {
        this.confirmed.delete(element.id);
        this.tombstones.set(element.id, element);
        if (current[element.id] && !this.dirty.has(element.id)) cascaded.push(element.id);
      } else {
        this.confirmed.set(element.id, element);
        this.tombstones.delete(element.id);
        live.push(element);
      }
    }
    if (!this.frozen) {
      this.options.acknowledge(live);
      if (cascaded.length > 0) this.options.applyAuthoritative([], cascaded);
      this.options.onRevision?.(this.revision);
    }
  }

  /** Spec 11 "Conflict Resolution": take the server state, then re-send the compatible rest of the batch. */
  private resolveConflicts(
    batch: PendingBatch,
    conflicts: readonly { elementId: string; element: CanvasElement | null }[],
  ): void {
    const live: CanvasElement[] = [];
    const removed: string[] = [];
    for (const { elementId, element } of conflicts) {
      this.dirty.delete(elementId);
      if (element && !element.deletedAt) {
        this.confirmed.set(elementId, element);
        this.tombstones.delete(elementId);
        live.push(element);
      } else {
        this.confirmed.delete(elementId);
        if (element) this.tombstones.set(elementId, element);
        removed.push(elementId);
      }
    }
    const conflicting = new Set(conflicts.map((c) => c.elementId));
    for (const id of batch.ids) if (!conflicting.has(id)) this.dirty.add(id);
    if (!this.frozen) this.options.applyAuthoritative(live, removed);
    this.notice = {
      status: 'saved',
      message:
        conflicts.length === 1
          ? 'An element was changed by someone else; your change to it was replaced.'
          : `${conflicts.length} elements were changed by someone else; your changes to them were replaced.`,
    };
  }

  /** Restores the confirmed state of elements whose changes the server rejected. */
  private revert(ids: readonly string[]): void {
    const live: CanvasElement[] = [];
    const removed: string[] = [];
    for (const id of ids) {
      this.dirty.delete(id);
      const confirmed = this.confirmed.get(id);
      if (confirmed) live.push(confirmed);
      else removed.push(id);
    }
    if (!this.frozen) this.options.applyAuthoritative(live, removed);
  }

  private busyIds(): Set<string> {
    return new Set([...this.dirty, ...(this.pending?.ids ?? [])]);
  }

  private isNewer(element: CanvasElement): boolean {
    const known =
      this.stash.get(element.id) ??
      this.confirmed.get(element.id) ??
      this.tombstones.get(element.id);
    return !known || element.version > known.version;
  }

  private accept(element: CanvasElement, live: CanvasElement[], removed: string[]): void {
    this.stash.delete(element.id);
    if (element.deletedAt) {
      this.confirmed.delete(element.id);
      this.tombstones.set(element.id, element);
      removed.push(element.id);
    } else {
      this.confirmed.set(element.id, element);
      this.tombstones.delete(element.id);
      live.push(element);
    }
  }

  /** Applies stashed remote states of elements whose local changes have settled. */
  private releaseStash(): void {
    if (this.stash.size === 0) return;
    const busy = this.busyIds();
    const live: CanvasElement[] = [];
    const removed: string[] = [];
    for (const [id, element] of [...this.stash]) {
      if (busy.has(id)) continue;
      const confirmed = this.confirmed.get(id);
      if (confirmed && element.version <= confirmed.version) this.stash.delete(id);
      else this.accept(element, live, removed);
    }
    this.applyToEditor(live, removed);
  }

  private applyToEditor(live: CanvasElement[], removed: string[]): void {
    if (!this.frozen && (live.length > 0 || removed.length > 0))
      this.options.applyAuthoritative(live, removed);
  }

  private status(status: SyncStatus, message: string | null): void {
    if (!this.frozen) this.options.onStatus(status, message);
  }
}
