import 'fake-indexeddb/auto';

import type { MindMapTopic } from '@board/contracts';
import { ApiError } from '@board/api-client';
import { addChild, removeTopics } from '@board/mindmap-engine';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSyncStore } from '~/features/canvas/stores/sync-store';

import { useMindMapStore } from '../stores/mindmap-store';
import { BOARD, FakeLocks, SESSION, snapshot, topic, treeOf, USER, uuid } from '../test-fixtures';
import { connectMindMapSync, type MindMapSyncConnection } from './connect-mindmap-sync';
import { type MindMapQueue, OfflineQueue, type QueueEntry, type QueueKey } from './offline-queue';
import { FakeMindMapServer } from './test-server';

const store = () => useMindMapStore.getState();
const A = uuid(1);
const B = uuid(2);
const A1 = uuid(11);
const A2 = uuid(12);

/** Queue without persistence for tests that are not about it. */
class MemoryQueue implements MindMapQueue {
  readonly entries = new Map<string, QueueEntry>();
  hold(): void {}
  close(): void {}
  adoptable(): Promise<QueueEntry[]> {
    return Promise.resolve([]);
  }
  save(entry: QueueEntry): Promise<void> {
    this.entries.set(entry.clientId, structuredClone(entry));
    return Promise.resolve();
  }
  remove(key: QueueKey): Promise<void> {
    this.entries.delete(key.clientId);
    return Promise.resolve();
  }
}

let server: FakeMindMapServer;
let conflicts: { message: string; lost: string | undefined }[];
let connections: MindMapSyncConnection[];
let counter: number;
const newId = () => uuid(1000 + ++counter);

function connect(queue: MindMapQueue = new MemoryQueue()): MindMapSyncConnection {
  const snap = server.snapshot();
  store().start(SESSION, snap, []);
  const connection = connectMindMapSync(BOARD, snap, USER, {
    api: server,
    queue,
    onConflict: (message, lost) => conflicts.push({ message, lost }),
  });
  connections.push(connection);
  return connection;
}

const live = () =>
  Object.fromEntries(
    [...server.topics.values()].filter((t) => t.deletedAt === null).map((t) => [t.id, t]),
  );
const shape = (topics: Readonly<Record<string, MindMapTopic>>) =>
  Object.values(topics)
    .map(({ id, parentId, orderKey, side, title, version }) => ({
      id,
      parentId,
      orderKey,
      side,
      title,
      version,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  server = new FakeMindMapServer(
    snapshot([
      topic(A, BOARD, 'a0', { side: 'RIGHT' }),
      topic(A1, A, 'a0'),
      topic(A2, A1, 'a0'),
      topic(B, BOARD, 'a1', { side: 'LEFT' }),
    ]),
  );
  conflicts = [];
  connections = [];
  counter = 0;
});

afterEach(() => {
  for (const connection of connections) connection.disconnect();
  vi.clearAllTimers();
  vi.useRealTimers();
  store().reset();
});

describe('MindMapSync', () => {
  it('20 rapid addChild/rename edits while one batch is in flight are all committed in order, parents before children', async () => {
    const { sync } = connect();
    server.latencyMs = 1_000;
    let parent = A;
    store().applyEdit(addChild(treeOf(store().topics), parent, newId));
    parent = store().primary!;
    await vi.advanceTimersByTimeAsync(500);
    expect(server.apply).toHaveBeenCalledTimes(1);

    // 19 more edits while the first batch is in flight: nested adds and renames of in-flight topics.
    for (let i = 1; i < 20; i++) {
      if (i % 2 === 1) {
        store().rename(parent, `Topic ${i}`);
      } else {
        store().applyEdit(addChild(treeOf(store().topics), parent, newId));
        parent = store().primary!;
      }
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(server.apply).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(sync.unsaved).toBe(false);
    // One batch at a time: the second batch carries everything edited during the first.
    expect(server.sent.length).toBeGreaterThanOrEqual(2);
    expect(server.sent[1]!.baseRevision).toBe('2');
    expect(shape(store().topics)).toEqual(shape(live()));
    expect(store().topics[parent]?.title).toBe('Topic 19');
    expect(conflicts).toEqual([]);
    expect(useSyncStore.getState().status).toBe('saved');
  });

  it('keeps a rename made while the add was in flight', async () => {
    connect();
    server.latencyMs = 1_000;
    store().applyEdit(addChild(treeOf(store().topics), B, newId));
    const added = store().primary!;
    await vi.advanceTimersByTimeAsync(500);
    store().rename(added, 'Typed meanwhile');
    await vi.advanceTimersByTimeAsync(1_100);
    // The add committed; the local title is not replaced by the committed (empty) one.
    expect(server.topics.get(added)?.title).toBe('');
    expect(store().topics[added]).toMatchObject({ title: 'Typed meanwhile', version: 1 });

    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.topics.get(added)?.title).toBe('Typed meanwhile');
    expect(store().topics[added]?.version).toBe(2);
  });

  it('server REATTACHED resolution updates local parent without conflict notice', async () => {
    connect();
    store().applyEdit(addChild(treeOf(store().topics), A1, newId));
    const added = store().primary!;
    // Someone else deletes A (and its subtree) before the add arrives.
    server.commitOther([{ type: 'DELETE_TOPIC', topicId: A, expectedVersion: 1, payload: {} }]);

    await vi.advanceTimersByTimeAsync(500);
    expect(server.topics.get(added)?.parentId).toBe(BOARD);
    expect(store().topics[added]?.parentId).toBe(BOARD);
    // The revision gap brought the other user's deletion.
    expect(store().topics[A]).toBeUndefined();
    expect(store().topics[A2]).toBeUndefined();
    expect(conflicts).toEqual([]);
    expect(useSyncStore.getState()).toMatchObject({ status: 'saved', message: null });
  });

  it('409 on UPDATE_TOPIC reports lost title via onConflict and keeps server title', async () => {
    const { sync } = connect();
    server.commitOther([
      {
        type: 'UPDATE_TOPIC',
        topicId: B,
        expectedVersion: 1,
        payload: { changes: { title: 'Theirs' } },
      },
    ]);
    store().rename(B, 'Mine');
    store().rename(A, 'Also mine');

    await vi.advanceTimersByTimeAsync(500);
    expect(conflicts).toEqual([{ message: 'This map was changed by someone else.', lost: 'Mine' }]);
    expect(store().topics[B]).toMatchObject({ title: 'Theirs', version: 2 });
    // The compatible rest of the batch is sent again.
    expect(server.topics.get(A)?.title).toBe('Also mine');
    expect(server.topics.get(B)?.title).toBe('Theirs');
    expect(sync.unsaved).toBe(false);
  });

  it('commit with revision gap pulls changes', async () => {
    connect();
    server.commitOther([
      {
        type: 'UPDATE_TOPIC',
        topicId: B,
        expectedVersion: 1,
        payload: { changes: { title: 'Remote' } },
      },
    ]);
    store().rename(A, 'Local');

    await vi.advanceTimersByTimeAsync(500);
    expect(server.changes).toHaveBeenCalledWith(BOARD, '1');
    expect(store().topics[B]).toMatchObject({ title: 'Remote', version: 2 });
    expect(store().topics[A]).toMatchObject({ title: 'Local', version: 2 });
  });

  it('pulls changes when the window becomes visible again', async () => {
    const { sync } = connect();
    server.commitOther([
      {
        type: 'UPDATE_TOPIC',
        topicId: B,
        expectedVersion: 1,
        payload: { changes: { title: 'Remote' } },
      },
    ]);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);

    expect(server.changes).toHaveBeenCalledWith(BOARD, '1');
    expect(store().topics[B]?.title).toBe('Remote');
    expect(sync.baseRevision).toBe('2');
  });

  it('deleting a subtree sends one DELETE_TOPIC', async () => {
    connect();
    store().applyEdit(removeTopics(treeOf(store().topics), [A]));

    await vi.advanceTimersByTimeAsync(500);
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0]!.operations).toEqual([
      { type: 'DELETE_TOPIC', topicId: A, expectedVersion: 1, payload: {} },
    ]);
    expect(server.topics.get(A2)?.deletedAt).not.toBeNull();
  });

  it('restores a deleted subtree parent-first on undo', async () => {
    const { sync } = connect();
    const before = store().topics;
    store().applyEdit(removeTopics(treeOf(before), [A]));
    await vi.advanceTimersByTimeAsync(500);

    store().restoreStates(
      new Map([A2, A1, A].map((id): [string, MindMapTopic] => [id, before[id]!])),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(
      server.sent[1]!.operations.map((op) => [op.type, 'topicId' in op && op.topicId]),
    ).toEqual([
      ['RESTORE_TOPIC', A],
      ['RESTORE_TOPIC', A1],
      ['RESTORE_TOPIC', A2],
    ]);
    expect(shape(store().topics)).toEqual(shape(live()));
    expect(sync.unsaved).toBe(false);
  });

  it('sends a layout change with the confirmed settings version', async () => {
    connect();
    store().setLayout('ORG_DOWN');
    await vi.advanceTimersByTimeAsync(500);

    expect(server.sent[0]!.operations).toEqual([
      { type: 'UPDATE_MAP', expectedVersion: 1, payload: { changes: { layout: 'ORG_DOWN' } } },
    ]);
    expect(store().settings).toEqual({ layout: 'ORG_DOWN', version: 2 });
  });

  it('re-sends a failed batch with the same operation id', async () => {
    connect();
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().rename(A, 'Offline');
    await vi.advanceTimersByTimeAsync(500);
    expect(useSyncStore.getState().status).toBe('retrying');

    await vi.advanceTimersByTimeAsync(1_000);
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]!.operationId).toBe(server.sent[0]!.operationId);
    expect(server.topics.get(A)?.title).toBe('Offline');
  });
});

describe('offline queue', () => {
  let factory: IDBFactory;
  let locks: FakeLocks;
  const queue = () => new OfflineQueue({ indexedDB: factory, locks });

  beforeEach(() => {
    factory = new IDBFactory();
    locks = new FakeLocks();
  });

  /** All saved queues (read directly from IndexedDB). */
  async function stored(): Promise<QueueEntry[]> {
    const request = (r: IDBRequest) =>
      new Promise<unknown>((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'));
      });
    const db = (await request(factory.open('board-mindmaps'))) as IDBDatabase;
    try {
      return (await request(
        db.transaction('queues').objectStore('queues').getAll(),
      )) as QueueEntry[];
    } finally {
      db.close();
    }
  }

  /** Closes the editor while the API is unreachable; resolves when its queue can be adopted. */
  async function closeOffline(connection: MindMapSyncConnection): Promise<void> {
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    connections.splice(connections.indexOf(connection), 1);
    connection.disconnect();
    const probe = queue();
    await vi.waitFor(async () => expect(await probe.adoptable(BOARD, USER)).toHaveLength(1));
    probe.close();
    await vi.advanceTimersByTimeAsync(0);
  }

  it('pending queue persisted; new sync instance adopts it and resends inFlight with the same operationId', async () => {
    const tab = connect(queue());
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().rename(A, 'Sent before closing');
    await vi.waitFor(() => expect(server.apply).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(useSyncStore.getState().status).toBe('retrying'));
    // Edited again while the batch waits for its retry.
    store().rename(B, 'Not sent yet');
    await vi.advanceTimersByTimeAsync(100);
    await vi.waitFor(async () => {
      const [entry] = await stored();
      expect(entry?.inFlight?.operationId).toBe(server.sent[0]!.operationId);
      expect(entry?.dirty[B]?.title).toBe('Not sent yet');
    });
    await closeOffline(tab);
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]!.operationId).toBe(server.sent[0]!.operationId);

    const messages: (string | null)[] = [];
    const unsubscribe = useSyncStore.subscribe((state) => messages.push(state.message));
    connect(queue());
    expect(store().topics[A]?.title).toBe(A);
    await vi.waitFor(() =>
      expect(messages).toContain('2 unsaved changes from your last session are being saved'),
    );
    unsubscribe();
    await vi.waitFor(() => expect(server.topics.get(B)?.title).toBe('Not sent yet'));
    expect(server.sent[2]!.operationId).toBe(server.sent[0]!.operationId);
    expect(server.topics.get(A)?.title).toBe('Sent before closing');
    expect(store().topics[A]?.title).toBe('Sent before closing');
    expect(store().topics[B]?.title).toBe('Not sent yet');
    // Acknowledged queues are removed.
    await vi.waitFor(() => expect(useSyncStore.getState().status).toBe('saved'));
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
  });

  it('queue locked by another live tab is not adopted', async () => {
    const other = queue();
    other.hold('live-tab');
    await other.save({
      boardId: BOARD,
      userId: USER,
      clientId: 'live-tab',
      inFlight: null,
      dirty: { [A]: { ...server.topics.get(A)!, title: 'Other tab' } },
      updatedAt: '2026-12-02T10:00:00.000Z',
    });

    connect(queue());
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store().topics[A]?.title).toBe(A);
    expect(server.apply).not.toHaveBeenCalled();
  });

  it('403 on adopt discards queue and reports notice', async () => {
    const old = queue();
    await old.save({
      boardId: BOARD,
      userId: USER,
      clientId: 'old-tab',
      inFlight: {
        operationId: uuid(77),
        boardId: BOARD,
        clientId: 'old-tab',
        baseRevision: '1',
        operations: [
          {
            type: 'UPDATE_TOPIC',
            topicId: A,
            expectedVersion: 1,
            payload: { changes: { title: 'x' } },
          },
        ],
      },
      dirty: { [B]: { ...server.topics.get(B)!, title: 'Lost' } },
      updatedAt: '2026-12-02T10:00:00.000Z',
    });
    server.failures.push(new ApiError(403, 'FORBIDDEN', 'No access'));

    const { sync } = connect(queue());
    await vi.waitFor(() => expect(useSyncStore.getState().status).toBe('error'));
    expect(useSyncStore.getState().message).toBe(
      'Unsaved changes to this map could not be saved because you no longer have access.',
    );
    expect(store().topics[B]?.title).toBe(B);
    expect(sync.unsaved).toBe(false);
    expect(server.apply).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
  });
});
