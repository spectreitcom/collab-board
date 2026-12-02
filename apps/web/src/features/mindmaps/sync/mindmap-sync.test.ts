import 'fake-indexeddb/auto';

import { DEFAULT_MAP_APPEARANCE, type MindMapSettings, type MindMapTopic } from '@board/contracts';
import { ApiError } from '@board/api-client';
import { addChild, removeTopics } from '@board/mindmap-engine';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RETRY_DELAYS_MS } from '~/lib/sync/retry';
import { useSyncStore } from '~/lib/sync/sync-store';

import { useMindMapStore } from '../stores/mindmap-store';
import { BOARD, FakeLocks, SESSION, snapshot, topic, treeOf, USER, uuid } from '../test-fixtures';
import {
  connectMindMapSync,
  mindMapSyncReleased,
  type MindMapSyncConnection,
  RELEASE_WAIT_MS,
} from './connect-mindmap-sync';
import { SAVE_DEBOUNCE_MS } from './mindmap-sync';
import { type MindMapQueue, OfflineQueue, type QueueEntry, type QueueKey } from './offline-queue';
import { PERSIST_DEBOUNCE_MS } from './queue-persister';
import { FakeMindMapServer } from './test-server';

const store = () => useMindMapStore.getState();
/*
 * Timers are fake: waits on the save debounce, server latency, retry delays or the bounded release wait advance fake
 * time explicitly, a little past the boundary. `vi.waitFor` is not used: with fake timers it steps fake time 50 ms per
 * try within a 1 s real-time timeout, which a loaded machine misses. Real asynchronous work (fake IndexedDB runs on
 * `setImmediate`, the fake locks on promises) is awaited with `eventually`, which never moves fake time.
 */
const PAST_DEBOUNCE = SAVE_DEBOUNCE_MS + 1;
const LATENCY_MS = 1_000;

/**
 * Retries `check` after each turn of real asynchronous work (microtasks, then a `setImmediate` macrotask) without
 * moving fake time; bounded by turns, not by wall-clock time.
 */
async function eventually(check: () => unknown, turns = 1_000): Promise<void> {
  for (let turn = 0; ; turn++) {
    try {
      await check();
      return;
    } catch (error) {
      if (turn >= turns) throw error;
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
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
let persistFailures: string[];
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
    onPersistFailure: (message) => persistFailures.push(message),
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
  persistFailures = [];
  connections = [];
  counter = 0;
});

afterEach(async () => {
  for (const connection of connections) connection.disconnect();
  // The next test's editor waits for these to release their queues (bounded wait).
  const released = mindMapSyncReleased();
  await vi.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
  await released;
  vi.clearAllTimers();
  vi.useRealTimers();
  store().reset();
});

describe('MindMapSync', () => {
  it('20 rapid addChild/rename edits while one batch is in flight are all committed in order, parents before children', async () => {
    const { sync } = connect();
    server.latencyMs = LATENCY_MS;
    let parent = A;
    store().applyEdit(addChild(treeOf(store().topics), parent, newId));
    parent = store().primary!;
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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
    server.latencyMs = LATENCY_MS;
    store().applyEdit(addChild(treeOf(store().topics), B, newId));
    const added = store().primary!;
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    store().restoreStates(
      new Map([A2, A1, A].map((id): [string, MindMapTopic] => [id, before[id]!])),
    );
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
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
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent[0]!.operations).toEqual([
      { type: 'UPDATE_MAP', expectedVersion: 1, payload: { changes: { layout: 'ORG_DOWN' } } },
    ]);
    expect(store().settings).toEqual({
      layout: 'ORG_DOWN',
      ...DEFAULT_MAP_APPEARANCE,
      version: 2,
    });
  });

  it('sends appearance changes and topic content as UPDATE_MAP and UPDATE_TOPIC', async () => {
    const { sync } = connect();
    store().updateSettings({ theme: 'dark', lineStyle: 'ELBOW' });
    store().updateTopics([A], { markers: ['priority-2'], style: { bold: true } });
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    const operations = server.sent.flatMap((batch) => batch.operations);
    expect(operations).toEqual(
      expect.arrayContaining([
        {
          type: 'UPDATE_MAP',
          expectedVersion: 1,
          payload: { changes: { theme: 'dark', lineStyle: 'ELBOW' } },
        },
        {
          type: 'UPDATE_TOPIC',
          topicId: A,
          expectedVersion: 1,
          payload: { changes: { markers: ['priority-2'], style: { bold: true } } },
        },
      ]),
    );
    expect(server.topics.get(A)).toMatchObject({ markers: ['priority-2'], style: { bold: true } });
    expect(store().settings).toMatchObject({ theme: 'dark', lineStyle: 'ELBOW', version: 2 });
    expect(sync.unsaved).toBe(false);
  });

  it('undoes an image the server cannot use and says why', async () => {
    connect();
    server.rejectAsset = B;
    store().updateTopics([A], { image: { assetId: B, width: 100 } });
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(store().topics[A]?.image).toBeNull();
    expect(conflicts).toEqual([
      {
        message: "Some changes could not be saved: this image can't be used on this map.",
        lost: undefined,
      },
    ]);
    expect(useSyncStore.getState().message).toBe(
      "Some changes could not be saved: this image can't be used on this map.",
    );
  });

  it('sends the content of a topic added and filled before the add was saved', async () => {
    const { sync } = connect();
    store().applyEdit(addChild(treeOf(store().topics), A, () => uuid(500)));
    store().updateTopics([uuid(500)], { note: 'Remember' });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(server.topics.get(uuid(500))).toMatchObject({ note: 'Remember' });
    expect(sync.unsaved).toBe(false);
  });

  it('re-sends a failed batch with the same operation id', async () => {
    connect();
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().rename(A, 'Offline');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(useSyncStore.getState().status).toBe('retrying');

    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]! + 1);
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]!.operationId).toBe(server.sent[0]!.operationId);
    expect(server.topics.get(A)?.title).toBe('Offline');
  });

  it('reports the lost title of a moved and renamed topic that conflicts', async () => {
    connect();
    server.commitOther([
      {
        type: 'UPDATE_TOPIC',
        topicId: B,
        expectedVersion: 1,
        payload: { changes: { title: 'Theirs' } },
      },
    ]);
    store().applyEdit({
      move: [{ id: B, parentId: A, orderKey: 'a5', side: null }],
      select: B,
      edit: false,
    });
    store().rename(B, 'Mine');

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent[0]!.operations[0]).toMatchObject({ type: 'MOVE_TOPIC', topicId: B });
    expect(conflicts).toEqual([{ message: 'This map was changed by someone else.', lost: 'Mine' }]);
    expect(store().topics[B]).toMatchObject({ title: 'Theirs', parentId: BOARD });
  });

  it('a 422 TOPIC_LIMIT_EXCEEDED in a mixed batch keeps the other edits and reports the dropped ones', async () => {
    const { sync } = connect();
    server.topicLimit = server.topics.size + 1;
    store().rename(A, 'Renamed A');
    store().applyEdit(addChild(treeOf(store().topics), B, newId));
    const first = store().primary!;
    store().rename(first, 'First');
    store().applyEdit(addChild(treeOf(store().topics), B, newId));
    const second = store().primary!;
    store().rename(second, 'Second');
    store().rename(B, 'Renamed B');

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.topics.get(A)?.title).toBe('Renamed A');
    expect(server.topics.get(B)?.title).toBe('Renamed B');
    expect(server.topics.get(first)?.title).toBe('First');
    expect(server.topics.has(second)).toBe(false);
    expect(store().topics[second]).toBeUndefined();
    expect(shape(store().topics)).toEqual(shape(live()));
    expect(conflicts).toEqual([{ message: 'Some changes could not be saved.', lost: 'Second' }]);
    expect(useSyncStore.getState()).toMatchObject({
      status: 'error',
      message: 'Some changes could not be saved.',
    });
    expect(sync.unsaved).toBe(false);
  });

  it('a 400 on one operation keeps the rest of the batch', async () => {
    connect();
    server.rejectTitle = 'BAD';
    store().rename(A, 'BAD');
    store().rename(B, 'Fine');
    store().applyEdit(addChild(treeOf(store().topics), A2, newId));
    const added = store().primary!;

    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.topics.get(B)?.title).toBe('Fine');
    expect(server.topics.get(added)?.parentId).toBe(A2);
    expect(server.topics.get(A)?.title).toBe(A);
    expect(store().topics[A]?.title).toBe(A);
    expect(conflicts).toEqual([{ message: 'Some changes could not be saved.', lost: 'BAD' }]);
    // Each piece has its own operation id.
    expect(new Set(server.sent.map((batch) => batch.operationId)).size).toBe(server.sent.length);
  });

  it('takes the re-attached parent of a topic renamed while its add was in flight', async () => {
    connect();
    server.latencyMs = LATENCY_MS;
    store().applyEdit(addChild(treeOf(store().topics), A1, newId));
    const added = store().primary!;
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    // Someone else deletes A while the add is in flight; the user renames the new topic meanwhile.
    server.commitOther([{ type: 'DELETE_TOPIC', topicId: A, expectedVersion: 1, payload: {} }]);
    store().rename(added, 'Typed');

    await vi.advanceTimersByTimeAsync(LATENCY_MS + 1);
    expect(store().topics[added]).toMatchObject({ parentId: BOARD, title: 'Typed' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.sent[1]!.operations).toEqual([
      expect.objectContaining({ type: 'UPDATE_TOPIC', topicId: added }),
    ]);
    expect(server.topics.get(added)).toMatchObject({ parentId: BOARD, title: 'Typed' });
  });

  it('reports a failing offline queue once, apart from the save status', async () => {
    const failing = new MemoryQueue();
    failing.save = () => Promise.reject(new Error('quota'));
    connect(failing);
    store().rename(A, 'One');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    store().rename(A, 'Two');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(persistFailures).toEqual([
      'Offline protection unavailable: changes are saved only while this tab is open.',
    ]);
    expect(server.topics.get(A)?.title).toBe('Two');
    // The save status keeps reporting saves; the failure is shown on its own (sticky notice).
    expect(useSyncStore.getState()).toMatchObject({ status: 'saved', message: null });
  });

  it('a quick re-entry shows what the closed editor was still saving, and the next edit commits', async () => {
    const first = connect();
    server.latencyMs = LATENCY_MS;
    store().rename(A, 'Saved while closing');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.apply).toHaveBeenCalledTimes(1);
    connections.splice(connections.indexOf(first), 1);
    first.disconnect();
    server.latencyMs = 0;

    // Opened again at once: the snapshot is older than the commit still in flight.
    connect();
    expect(store().topics[A]?.title).toBe(A);
    // The commit in flight answers after its latency; the new editor then adopts and shows it.
    await vi.advanceTimersByTimeAsync(LATENCY_MS + 1);
    expect(store().topics[A]?.title).toBe('Saved while closing');
    expect(store().topics[A]?.version).toBe(2);

    store().rename(A, 'Next edit');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.topics.get(A)).toMatchObject({ title: 'Next edit', version: 3 });
    expect(conflicts).toEqual([]);
  });

  it('a 403 that is not about board access (CSRF, origin) keeps the edits and retries', async () => {
    const { sync } = connect();
    server.failures.push(new ApiError(403, 'FORBIDDEN', 'Missing or invalid CSRF token'));
    store().rename(A, 'Kept');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(useSyncStore.getState().status).toBe('error');
    expect(store().topics[A]?.title).toBe('Kept');
    expect(sync.unsaved).toBe(true);
    // The first retry comes after its delay.
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]! + 1);
    expect(server.topics.get(A)?.title).toBe('Kept');
    expect(server.sent[1]!.operationId).toBe(server.sent[0]!.operationId);
    expect(store().topics[A]?.title).toBe('Kept');
    expect(conflicts).toEqual([]);
    expect(useSyncStore.getState().status).toBe('saved');
  });

  it('a 403 BOARD_PERMISSION_DENIED reverts the unsaved edits', async () => {
    const { sync } = connect();
    server.failures.push(
      new ApiError(403, 'FORBIDDEN', 'No access', [], undefined, 'BOARD_PERMISSION_DENIED'),
    );
    store().rename(A, 'Gone');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(useSyncStore.getState().status).toBe('error');
    expect(store().topics[A]?.title).toBe(A);
    expect(sync.unsaved).toBe(false);
    expect(server.apply).toHaveBeenCalledTimes(1);
  });

  it('reports newer local titles of a rejected topic that the revert drops', async () => {
    connect();
    server.latencyMs = LATENCY_MS;
    server.rejectTitle = 'BAD';
    store().rename(A, 'BAD');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.apply).toHaveBeenCalledTimes(1);
    // Typed again while the rejected batch is in flight.
    store().rename(A, 'Newer');
    await vi.advanceTimersByTimeAsync(LATENCY_MS + PAST_DEBOUNCE + LATENCY_MS);

    expect(store().topics[A]?.title).toBe(A);
    expect(conflicts).toEqual([
      { message: 'Some changes could not be saved.', lost: 'BAD\nNewer' },
    ]);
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
    await eventually(async () => expect(await probe.adoptable(BOARD, USER)).toHaveLength(1));
    probe.close();
    await vi.advanceTimersByTimeAsync(0);
  }

  it('pending queue persisted; new sync instance adopts it and resends inFlight with the same operationId', async () => {
    const tab = connect(queue());
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().rename(A, 'Sent before closing');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await eventually(() => expect(server.apply).toHaveBeenCalledTimes(1));
    await eventually(() => expect(useSyncStore.getState().status).toBe('retrying'));
    // Edited again while the batch waits for its retry.
    store().rename(B, 'Not sent yet');
    await vi.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 1);
    await eventually(async () => {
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
    await eventually(() =>
      expect(messages).toContain('2 unsaved changes from your last session are being saved'),
    );
    unsubscribe();
    await eventually(() => expect(server.topics.get(B)?.title).toBe('Not sent yet'));
    expect(server.sent[2]!.operationId).toBe(server.sent[0]!.operationId);
    expect(server.topics.get(A)?.title).toBe('Sent before closing');
    expect(store().topics[A]?.title).toBe('Sent before closing');
    expect(store().topics[B]?.title).toBe('Not sent yet');
    // Acknowledged queues are removed.
    await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
    await eventually(async () => expect(await stored()).toEqual([]));
  });

  it('an editor remounted right after opening still adopts the queue of a closed tab', async () => {
    const tab = connect(queue());
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().rename(A, 'Left offline');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await eventually(() => expect(server.apply).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 1);
    await closeOffline(tab);

    // The editor mounts, unmounts at once (its adoption still pending) and mounts again.
    const first = connect(queue());
    connections.splice(connections.indexOf(first), 1);
    first.disconnect();
    connect(queue());
    await eventually(() => expect(server.topics.get(A)?.title).toBe('Left offline'));
    await eventually(async () => expect(await stored()).toEqual([]));
  });

  it('a new editor waits for every earlier editor to release its queues, not only the last one', async () => {
    const slow = queue();
    const slowClose = vi.spyOn(slow, 'close');
    const a = connect(slow);
    const slowMs = 3_000;
    server.latencyMs = slowMs;
    store().rename(A, 'Sent while closing');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await eventually(() => expect(server.apply).toHaveBeenCalledTimes(1));
    connections.splice(connections.indexOf(a), 1);
    a.disconnect(); // waits for its request in flight (≈ 2.9 s more)
    server.latencyMs = 0;
    const b = connect(queue());
    connections.splice(connections.indexOf(b), 1);
    b.disconnect(); // nothing to send: releases at once

    const next = queue();
    const adoptable = vi.spyOn(next, 'adoptable');
    connect(next);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(adoptable).not.toHaveBeenCalled();
    // The slow request answers after the rest of its latency.
    await vi.advanceTimersByTimeAsync(slowMs - 1_000 + 1);
    await eventually(() => expect(adoptable).toHaveBeenCalledTimes(1));
    expect(slowClose).toHaveBeenCalled();
    expect(slowClose.mock.invocationCallOrder[0]!).toBeLessThan(
      adoptable.mock.invocationCallOrder[0]!,
    );
  });

  it('a hanging request of a closed editor delays adoption only by the bounded wait', async () => {
    const a = connect(queue());
    server.latencyMs = 60_000;
    store().rename(A, 'Hanging');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await eventually(() => expect(server.apply).toHaveBeenCalledTimes(1));
    connections.splice(connections.indexOf(a), 1);
    a.disconnect();

    const next = queue();
    const adoptable = vi.spyOn(next, 'adoptable');
    connect(next);
    await vi.advanceTimersByTimeAsync(RELEASE_WAIT_MS - 100);
    expect(adoptable).not.toHaveBeenCalled();
    // Past the bounded wait; the rest (fake IndexedDB) is real asynchronous work.
    await vi.advanceTimersByTimeAsync(100 + 1);
    await eventually(() => expect(adoptable).toHaveBeenCalledTimes(1));
    server.latencyMs = 0;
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
    server.failures.push(
      new ApiError(403, 'FORBIDDEN', 'No access', [], undefined, 'BOARD_PERMISSION_DENIED'),
    );

    const { sync } = connect(queue());
    await eventually(() => expect(useSyncStore.getState().status).toBe('error'));
    expect(useSyncStore.getState().message).toBe(
      'Unsaved changes to this map could not be saved because you no longer have access.',
    );
    expect(store().topics[B]?.title).toBe(B);
    expect(sync.unsaved).toBe(false);
    expect(server.apply).toHaveBeenCalledTimes(1);
    await eventually(async () => expect(await stored()).toEqual([]));
  });

  it('adopts a queue saved before topic content existed: only the real changes are sent', async () => {
    // Saved by an editor without notes, markers, labels, links, images, styles or map appearance.
    const { note, markers, labels, hyperlink, image, style, ...legacy } = topic(A, BOARD, 'a0', {
      side: 'RIGHT',
      title: 'Renamed long ago',
    });
    void [note, markers, labels, hyperlink, image, style];
    await queue().save({
      boardId: BOARD,
      userId: USER,
      clientId: 'old-tab',
      inFlight: null,
      dirty: { [A]: legacy as MindMapTopic },
      settings: { layout: 'ORG_DOWN', version: 1 } as MindMapSettings,
      updatedAt: '2026-12-02T10:00:00.000Z',
    });

    connect(queue());
    await eventually(() => expect(server.topics.get(A)?.title).toBe('Renamed long ago'));
    await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
    const operations = server.sent.flatMap((b) => b.operations);
    expect(operations).toContainEqual(
      expect.objectContaining({
        type: 'UPDATE_TOPIC',
        topicId: A,
        payload: { changes: { title: 'Renamed long ago' } },
      }),
    );
    expect(operations).toContainEqual(
      expect.objectContaining({ type: 'UPDATE_MAP', payload: { changes: { layout: 'ORG_DOWN' } } }),
    );
    expect(operations).toHaveLength(2);
    // Strict: no content field absent in the old state is sent as `undefined` (dropped by JSON, then `{}`).
    expect(
      operations.map((op) => (op.type === 'UPDATE_TOPIC' ? Object.keys(op.payload.changes) : [])),
    ).toContainEqual(['title']);
    expect(store().topics[A]).toMatchObject({ note: '', markers: [], labels: [], style: {} });
    expect(store().settings).toMatchObject({ layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE });
    expect(conflicts).toEqual([]);
  });

  it('TOPIC_EXISTS after adoption recovers the topic', async () => {
    const X = uuid(50);
    server.commitOther([
      {
        type: 'ADD_TOPIC',
        topicId: X,
        payload: { parentId: B, orderKey: 'a0', side: null, title: 'Old' },
      },
    ]);
    server.commitOther([{ type: 'DELETE_TOPIC', topicId: X, expectedVersion: 1, payload: {} }]);
    await queue().save({
      boardId: BOARD,
      userId: USER,
      clientId: 'old-tab',
      inFlight: null,
      dirty: { [X]: topic(X, B, 'a0', { title: 'Mine' }) },
      updatedAt: '2026-12-02T10:00:00.000Z',
    });

    connect(queue());
    await eventually(() => expect(server.topics.get(X)?.title).toBe('Mine'));
    await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
    expect(server.topics.get(X)?.deletedAt).toBeNull();
    expect(server.sent.flatMap((b) => b.operations.map((op) => op.type))).toEqual([
      'ADD_TOPIC',
      'RESTORE_TOPIC',
      'UPDATE_TOPIC',
    ]);
    expect(store().topics[X]).toMatchObject({
      title: 'Mine',
      version: server.topics.get(X)!.version,
    });
    expect(conflicts).toEqual([]);
  });
});
