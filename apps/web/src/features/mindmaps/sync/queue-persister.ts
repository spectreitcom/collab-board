import type { MindMapOperationRequest, MindMapSettings, MindMapTopic } from '@board/contracts';

import { type MindMapStructure, STRUCTURE_KINDS, type StructureKind } from '../model/structure';
import type { MindMapQueue, QueueEntry, QueueKey } from './offline-queue';

/** Local changes are written to the offline queue after this quiet period. */
export const PERSIST_DEBOUNCE_MS = 100;

/**
 * What a tab has not saved yet: the batch being sent and the topics, structure objects (and settings) changed besides
 * it.
 */
export interface UnsavedWork {
  inFlight: MindMapOperationRequest | null;
  dirty: Iterable<string>;
  structure: { [K in StructureKind]: Iterable<string> };
  settings: boolean;
}

export interface QueuePersisterOptions {
  queue: Pick<MindMapQueue, 'save' | 'remove'> | undefined;
  key: QueueKey;
  /** The unsaved work at this moment; null when everything is saved (the queue is removed). */
  work(): UnsavedWork | null;
  topics(): Readonly<Record<string, MindMapTopic>>;
  structure(): MindMapStructure;
  settings(): MindMapSettings | null;
  /** The queue could not be written (reported once per session). */
  onFailure(): void;
}

/** Mirrors a tab's unsaved work to its offline queue entry: debounced after changes, immediately when asked. */
export class QueuePersister {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failed = false;

  constructor(private readonly options: QueuePersisterOptions) {}

  schedule(): void {
    if (!this.options.queue) return;
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.now();
    }, PERSIST_DEBOUNCE_MS);
  }

  /** Writes the current state now (removes the entry when nothing is unsaved). */
  now(): Promise<void> {
    this.cancel();
    const queue = this.options.queue;
    if (!queue) return Promise.resolve();
    const work = this.options.work();
    const write = work ? queue.save(this.entry(work)) : queue.remove(this.options.key);
    return write.catch(() => this.fail());
  }

  /** Removes another (adopted) queue entry. */
  remove(key: QueueKey): Promise<void> {
    const { boardId, userId, clientId } = key;
    return (
      this.options.queue?.remove({ boardId, userId, clientId }).catch(() => this.fail()) ??
      Promise.resolve()
    );
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.options.onFailure();
  }

  private entry(work: UnsavedWork): QueueEntry {
    const topics = this.options.topics();
    const structure = this.options.structure();
    const settings = this.options.settings();
    const records: Partial<Pick<QueueEntry, StructureKind>> = {};
    for (const kind of STRUCTURE_KINDS) {
      const ids = [...work.structure[kind]];
      if (ids.length === 0) continue;
      const local = structure[kind] as Readonly<Record<string, unknown>>;
      Object.assign(records, {
        [kind]: Object.fromEntries(ids.map((id) => [id, local[id] ?? null])),
      });
    }
    return {
      ...this.options.key,
      inFlight: work.inFlight,
      dirty: Object.fromEntries([...work.dirty].map((id) => [id, topics[id] ?? null])),
      ...records,
      ...(work.settings && settings ? { settings } : {}),
      updatedAt: new Date().toISOString(),
    };
  }
}
