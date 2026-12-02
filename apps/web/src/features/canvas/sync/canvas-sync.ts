import type {
  BoardOperationRequest,
  BoardOperationResult,
  CanvasElement,
  ElementOperation,
} from '@board/contracts';
import { ApiError, canvasConflictsOf } from '@board/api-client';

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
 * Persists local edits as board operations (spec 11 "Real-Time Operation Flow" steps 2–3, autosave over REST until
 * the WebSocket transport arrives in Phase 6).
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

  constructor(private readonly options: CanvasSyncOptions) {
    this.revision = options.revision;
    for (const element of options.confirmed) this.confirmed.set(element.id, element);
  }

  get unsaved(): boolean {
    return this.dirty.size > 0 || this.pending !== null;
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
      if (!(await this.send(this.pending))) return;
    }
    const notice = this.notice;
    this.notice = null;
    this.status(notice?.status ?? 'saved', notice?.message ?? null);
  }

  private currentElements(): Readonly<Record<string, CanvasElement>> {
    return this.frozen ?? this.options.elements();
  }

  private nextBatch(): PendingBatch | null {
    const current = this.currentElements();
    const typeOf = (id: string) => (current[id] ?? this.confirmed.get(id))?.type;
    // Connectors last: deleting an element deletes its connectors first on the server (cascade).
    const ids = [...this.dirty].sort(
      (a, b) => Number(typeOf(a) === 'CONNECTOR') - Number(typeOf(b) === 'CONNECTOR'),
    );
    const operations: ElementOperation[] = [];
    const batchIds: string[] = [];
    let bytes = 0;
    for (const id of ids) {
      const diff = diffElement(this.confirmed.get(id), current[id]);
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
    for (const element of result.elements) {
      if (element.deletedAt) this.confirmed.delete(element.id);
      else {
        this.confirmed.set(element.id, element);
        live.push(element);
      }
    }
    if (!this.frozen) {
      this.options.acknowledge(live);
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
        live.push(element);
      } else {
        this.confirmed.delete(elementId);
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

  private status(status: SyncStatus, message: string | null): void {
    if (!this.frozen) this.options.onStatus(status, message);
  }
}
