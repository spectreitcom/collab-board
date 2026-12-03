import {
  DEFAULT_MAP_APPEARANCE,
  emptyTopicContent,
  type MindMapBoundary,
  type MindMapOperationRequest,
  type MindMapRelationship,
  type MindMapSettings,
  type MindMapSummary,
  type MindMapTopic,
} from '@board/contracts';

/*
 * Unsaved mind map edits survive offline and tab close (spec "Saving model in the editor", ADR-020): each editor tab
 * keeps its pending work in IndexedDB under [boardId, userId, clientId] and holds the Web Lock
 * `mindmap-queue:<clientId>` for its lifetime. A queue whose lock is free belongs to a tab that is gone; the next
 * editor of the same map and user adopts it (taking over the lock until the queue is removed).
 */

const DB_NAME = 'board-mindmaps';
const DB_VERSION = 1;
const STORE = 'queues';

export interface QueueKey {
  boardId: string;
  userId: string;
  clientId: string;
}

export interface QueueEntry extends QueueKey {
  /** The batch that was being sent: re-sent unchanged (same `operationId`, applied at most once). */
  inFlight: MindMapOperationRequest | null;
  /** Local states (null = deleted) of topics with changes not in `inFlight`. */
  dirty: Record<string, MindMapTopic | null>;
  /** Local states (null = deleted) of relationships with changes not in `inFlight` (absent in MM2 queues). */
  relationships?: Record<string, MindMapRelationship | null>;
  /** Local states (null = deleted) of boundaries with changes not in `inFlight` (absent in MM2 queues). */
  boundaries?: Record<string, MindMapBoundary | null>;
  /** Local states (null = deleted) of summaries with changes not in `inFlight` (absent in MM2 queues). */
  summaries?: Record<string, MindMapSummary | null>;
  /** Local settings when the layout change is not saved yet. */
  settings?: MindMapSettings;
  updatedAt: string;
}

/** The part of the Web Locks API the queue uses (`navigator.locks`). */
export interface QueueLocks {
  request(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: { name: string } | null) => unknown,
  ): Promise<unknown>;
}

export interface MindMapQueue {
  /** Holds this tab's lock until `close()`. */
  hold(clientId: string): void;
  save(entry: QueueEntry): Promise<void>;
  /** Deletes a queue (and releases its lock if it was adopted). */
  remove(key: QueueKey): Promise<void>;
  /** Queues of this map and user left by tabs that are gone; their locks are held until `remove` or `close`. */
  adoptable(boardId: string, userId: string): Promise<QueueEntry[]>;
  /** Releases all locks of this tab. */
  close(): void;
}

export const queueLockName = (clientId: string): string => `mindmap-queue:${clientId}`;

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted'));
  });
}

/**
 * Queues saved by editors before topic content and map appearance existed (MM1), or before the map style settings
 * (MM2: spacing, line width, tapered branches, font, background pattern), lack those fields, and queues of MM2 editors
 * lack `summaryId` / `floatingPosition` on topics; they get the defaults (what the server stores for such maps and
 * topics), so the editor draws them and the diff sends only real changes. Structure records missing in older queues
 * mean nothing changed there.
 */
export function normaliseQueueEntry(entry: QueueEntry): QueueEntry {
  const dirty: Record<string, MindMapTopic | null> = {};
  for (const [id, topic] of Object.entries(entry.dirty))
    dirty[id] = topic ? { ...emptyTopicContent(), ...withoutUndefined(topic) } : null;
  return {
    ...entry,
    dirty,
    ...(entry.settings
      ? { settings: { ...DEFAULT_MAP_APPEARANCE, ...withoutUndefined(entry.settings) } }
      : {}),
  };
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

const keyOf = (key: QueueKey): IDBValidKey => [key.boardId, key.userId, key.clientId];

export interface QueueEnvironment {
  indexedDB: IDBFactory | undefined;
  locks: QueueLocks | undefined;
}

function browserEnvironment(): QueueEnvironment {
  return {
    indexedDB: typeof indexedDB === 'undefined' ? undefined : indexedDB,
    locks: typeof navigator === 'undefined' ? undefined : navigator.locks,
  };
}

export class OfflineQueue implements MindMapQueue {
  private database: Promise<IDBDatabase> | null = null;
  /** Release functions of held locks by client id. */
  private readonly held = new Map<string, () => void>();
  private readonly own = new Set<string>();
  private closed = false;

  constructor(private readonly env: QueueEnvironment = browserEnvironment()) {}

  hold(clientId: string): void {
    if (this.held.has(clientId)) return;
    this.closed = false;
    this.own.add(clientId);
    void this.lock(clientId, false).catch(() => undefined);
  }

  async save(entry: QueueEntry): Promise<void> {
    const db = await this.db();
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put(entry);
    await committed(transaction);
  }

  async remove(key: QueueKey): Promise<void> {
    const db = await this.db();
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).delete(keyOf(key));
    await committed(transaction);
    if (!this.own.has(key.clientId)) this.release(key.clientId);
  }

  async adoptable(boardId: string, userId: string): Promise<QueueEntry[]> {
    if (!this.env.locks) return [];
    const db = await this.db();
    // Arrays sort after strings: [boardId, userId, []] bounds every client id of this map and user.
    const range = IDBKeyRange.bound([boardId, userId], [boardId, userId, []]);
    const candidates = await done(
      db.transaction(STORE).objectStore(STORE).getAll(range) as IDBRequest<QueueEntry[]>,
    );
    const adopted: QueueEntry[] = [];
    for (const candidate of candidates) {
      if (this.held.has(candidate.clientId)) continue;
      if (!(await this.lock(candidate.clientId, true))) continue;
      // Read again under the lock: the owner may have saved or removed it meanwhile.
      const entry = await done(
        db.transaction(STORE).objectStore(STORE).get(keyOf(candidate)) as IDBRequest<
          QueueEntry | undefined
        >,
      );
      if (entry) adopted.push(normaliseQueueEntry(entry));
      else this.release(candidate.clientId);
    }
    return adopted;
  }

  close(): void {
    this.closed = true;
    for (const clientId of [...this.held.keys()]) this.release(clientId);
    this.own.clear();
  }

  private release(clientId: string): void {
    this.held.get(clientId)?.();
    this.held.delete(clientId);
  }

  /** Acquires the queue lock of `clientId` and keeps it until `release`; false when it is held elsewhere. */
  private lock(clientId: string, ifAvailable: boolean): Promise<boolean> {
    const locks = this.env.locks;
    if (!locks) return Promise.resolve(false);
    return new Promise<boolean>((resolve, reject) => {
      locks
        .request(queueLockName(clientId), { ifAvailable }, (lock) => {
          // Closed before the lock was granted: let it go at once.
          if (!lock || this.closed) {
            resolve(false);
            return undefined;
          }
          return new Promise<void>((release) => {
            this.held.set(clientId, release);
            resolve(true);
          });
        })
        .catch(reject);
    });
  }

  private db(): Promise<IDBDatabase> {
    const factory = this.env.indexedDB;
    if (!factory) return Promise.reject(new Error('IndexedDB is not available'));
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: ['boardId', 'userId', 'clientId'] });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB is not available'));
    }).catch((error: unknown) => {
      this.database = null;
      throw error;
    });
    return this.database;
  }
}
