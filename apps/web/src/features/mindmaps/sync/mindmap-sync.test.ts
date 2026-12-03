import 'fake-indexeddb/auto';

import {
  DEFAULT_MAP_APPEARANCE,
  MindMapOperationRequestSchema,
  type MindMapSettings,
  type MindMapTopic,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import {
  addBoundary,
  addChild,
  addSibling,
  addSummary,
  detach,
  insertParent,
  moveTo,
  removeTopics,
} from '@board/mindmap-engine';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RETRY_DELAYS_MS } from '~/lib/sync/retry';
import { useSyncStore } from '~/lib/sync/sync-store';

import { MindMapHistory, storeHistoryTarget } from '../history/mindmap-history';
import { type ClipboardMapState, readPaste, writeBranches } from '../model/mindmap-clipboard';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import {
  BOARD,
  boundary,
  FakeLocks,
  relationship,
  SESSION,
  snapshot,
  summary,
  topic,
  treeOf,
  USER,
  uuid,
} from '../test-fixtures';
import {
  connectMindMapSync,
  mindMapSyncReleased,
  type MindMapSyncConnection,
  RELEASE_WAIT_MS,
} from './connect-mindmap-sync';
import { CONFLICT_MESSAGE, REJECTED_MESSAGE, SAVE_DEBOUNCE_MS } from './mindmap-sync';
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

const structureOfStore = () => {
  const { relationships, boundaries, summaries } = store();
  return { relationships, boundaries, summaries };
};
const mapStateOfStore = (): ClipboardMapState => ({
  boardId: BOARD,
  topics: store().topics,
  ...structureOfStore(),
});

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

  it('a refused image of a new topic costs only the image, not the rest of its content', async () => {
    const { sync } = connect();
    server.rejectAsset = B;
    store().applyEdit(addChild(treeOf(store().topics), A, () => uuid(500)));
    store().updateTopics([uuid(500)], {
      note: 'Kept',
      labels: ['kept'],
      image: { assetId: B, width: 100 },
    });
    await vi.advanceTimersByTimeAsync(4_000);

    expect(server.topics.get(uuid(500))).toMatchObject({
      note: 'Kept',
      labels: ['kept'],
      image: null,
    });
    expect(store().topics[uuid(500)]).toMatchObject({
      note: 'Kept',
      labels: ['kept'],
      image: null,
    });
    expect(conflicts).toEqual([
      {
        message: "Some changes could not be saved: this image can't be used on this map.",
        lost: undefined,
      },
    ]);
    expect(sync.unsaved).toBe(false);
  });

  it('a pasted copy keeps an image another topic of the map already uses', async () => {
    const { sync } = connect();
    const asset = uuid(700);
    store().updateTopics([A1], { note: 'Source', image: { assetId: asset, width: 100 } });
    await vi.advanceTimersByTimeAsync(2_000);
    // As in a duplicated map: the asset belongs to another board, but this map already references it.
    server.rejectAsset = asset;

    const data = new Map<string, string>();
    store().select([A1], A1);
    writeBranches({ setData: (type, value) => void data.set(type, value) }, mapStateOfStore(), [
      A1,
    ]);
    const pasted = readPaste(
      { getData: (type) => data.get(type) ?? '' },
      mapStateOfStore(),
      B,
      newId,
    );
    if (!pasted || 'error' in pasted) throw new Error('expected an edit');
    store().applyEdit(pasted.edit);
    await vi.advanceTimersByTimeAsync(4_000);

    const copy = [...server.topics.values()].find((t) => t.note === 'Source' && t.id !== A1);
    expect(copy).toMatchObject({ parentId: B, image: { assetId: asset, width: 100 } });
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('sends a pasted branch with its content, ranges and relationship labels as valid operations', async () => {
    const { sync } = connect();
    store().updateTopics([A1], { note: 'Pasted note', labels: ['l'], style: { bold: true } });
    store().applyEdit(addBoundary(treeOf(store().topics), [A1], uuid(600))!);
    store().applyEdit(addChild(treeOf(store().topics, structureOfStore()), A, () => uuid(601)));
    store().stopEditing();
    store().applyEdit({
      relationships: {
        add: [
          {
            id: uuid(602),
            fromTopicId: A1,
            toTopicId: uuid(601),
            controls: [
              { dx: 1, dy: 1 },
              { dx: 2, dy: 2 },
            ],
            label: 'rel',
          },
        ],
      },
      select: A1,
      edit: false,
    });
    store().renameBoundary(uuid(600), 'Group');
    await vi.advanceTimersByTimeAsync(2_000);

    const data = new Map<string, string>();
    store().select([A], A);
    writeBranches({ setData: (type, value) => void data.set(type, value) }, mapStateOfStore(), [A]);
    const pasted = readPaste(
      { getData: (type) => data.get(type) ?? '' },
      mapStateOfStore(),
      B,
      newId,
    );
    if (!pasted || 'error' in pasted) throw new Error('expected an edit');
    store().applyEdit(pasted.edit);
    await vi.advanceTimersByTimeAsync(4_000);

    expect(sync.unsaved).toBe(false);
    for (const request of server.sent)
      expect(MindMapOperationRequestSchema.safeParse(request).success).toBe(true);
    const copies = [...server.topics.values()].filter(
      (t) => t.parentId !== null && t.deletedAt === null,
    );
    const a1Copy = copies.find((t) => t.note === 'Pasted note' && t.id !== A1);
    expect(a1Copy).toMatchObject({ labels: ['l'], style: { bold: true } });
    expect([...server.boundaries.values()].filter((b) => b.title === 'Group')).toHaveLength(2);
    expect([...server.relationships.values()].filter((r) => r.label === 'rel')).toHaveLength(2);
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

describe('structure', () => {
  const C1 = uuid(21);
  const C2 = uuid(22);
  const C3 = uuid(23);
  const R = uuid(300);
  const G = uuid(400);
  const S = uuid(500);
  const T = uuid(501);

  let history: MindMapHistory;
  let stopHistory: () => void;
  beforeEach(() => {
    history = new MindMapHistory(storeHistoryTarget());
    stopHistory = subscribeMindMapChanges(
      ({ ids, previous, settingsPrevious, selectionPrevious, structure }) =>
        history.record(ids, previous, { settingsPrevious, selectionPrevious, structure }),
    );
  });
  afterEach(() => stopHistory());

  /** A with children C1, C2, C3 (and A1 → A2), B on the left; extra structure objects. */
  function withChildren(structure: Parameters<typeof snapshot>[1] = {}): FakeMindMapServer {
    return new FakeMindMapServer(
      snapshot(
        [
          topic(A, BOARD, 'a0', { side: 'RIGHT' }),
          topic(A1, A, 'Zz'),
          topic(A2, A1, 'a0'),
          topic(C1, A, 'a1'),
          topic(C2, A, 'a2'),
          topic(C3, A, 'a3'),
          topic(B, BOARD, 'a1', { side: 'LEFT' }),
        ],
        structure,
      ),
    );
  }
  const types = (batch: number) => server.sent[batch]!.operations.map((op) => op.type);
  const tree = () => treeOf(store().topics, store());

  it('ADD_SUMMARY batch contains no ADD_TOPIC for the summary topic', async () => {
    server = withChildren();
    const { sync } = connect();
    store().applyEdit(addSummary(tree(), [C1, C2], S, T)!);
    store().rename(T, 'Total');
    // A child of the summary topic, added before the summary was saved, follows in the next batch.
    store().applyEdit(addChild(tree(), T, () => uuid(502)));
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent[0]!.operations).toEqual([
      {
        type: 'ADD_SUMMARY',
        summaryId: S,
        payload: { parentTopicId: A, memberIds: [C1, C2], topicId: T, title: 'Total' },
      },
    ]);
    expect(server.sent[1]!.operations).toEqual([
      expect.objectContaining({ type: 'ADD_TOPIC', topicId: uuid(502) }),
    ]);
    expect(server.topics.get(T)).toMatchObject({ summaryId: S, title: 'Total', parentId: A });
    expect(store().summaries[S]).toMatchObject({ memberIds: [C1, C2], version: 1 });
    expect(sync.unsaved).toBe(false);
  });

  it('a boundary over a topic moved in the same batch is added after the move is saved', async () => {
    server = withChildren();
    const { sync } = connect();
    store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 0 })!);
    store().applyEdit(addBoundary(tree(), [C2], G)!);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([
      ['MOVE_TOPIC'],
      ['ADD_BOUNDARY'],
    ]);
    expect(server.boundaries.get(G)).toMatchObject({ parentTopicId: B, memberIds: [C2] });
    expect(store().boundaries[G]).toMatchObject({ memberIds: [C2], version: 1 });
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('a summary over moved topics waits for the moves; a move under its summary topic waits for it', async () => {
    server = withChildren();
    const { sync } = connect();
    store().applyEdit(moveTo(tree(), C1, { parentId: B, index: 0 })!);
    store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 1 })!);
    store().applyEdit(addSummary(tree(), [C1, C2], S, T)!);
    store().applyEdit(moveTo(tree(), C3, { parentId: T, index: 0 })!);
    for (let batch = 0; batch < 3; batch++) await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    // The move under the summary topic follows ADD_SUMMARY in its batch.
    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([
      ['MOVE_TOPIC', 'MOVE_TOPIC'],
      ['ADD_SUMMARY', 'MOVE_TOPIC'],
    ]);
    expect(server.summaries.get(S)).toMatchObject({ parentTopicId: B, memberIds: [C1, C2] });
    expect(server.topics.get(C3)).toMatchObject({ parentId: T });
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('deleting a topic sends one DELETE_TOPIC: its relationships go with it on the server', async () => {
    server = withChildren({ relationships: [relationship(R, A2, B)] });
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [A]));
    expect(store().relationships[R]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['DELETE_TOPIC']]);
    expect(server.relationships.get(R)?.deletedAt).not.toBeNull();
    expect(sync.unsaved).toBe(false);
  });

  it('undo of a delete restores topic then relationship in one batch, in that order', async () => {
    server = withChildren({ relationships: [relationship(R, A2, B, { label: 'Needs' })] });
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [A]));
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(history.undo()).toBe('applied');
    expect(store().relationships[R]).toMatchObject({ label: 'Needs' });
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent).toHaveLength(2);
    const restored = types(1);
    expect(restored.at(-1)).toBe('RESTORE_RELATIONSHIP');
    expect(restored.slice(0, -1).every((type) => type === 'RESTORE_TOPIC')).toBe(true);
    expect(server.relationships.get(R)?.deletedAt).toBeNull();
    expect(store().relationships[R]?.version).toBe(server.relationships.get(R)!.version);
    expect(sync.unsaved).toBe(false);
    expect(conflicts).toEqual([]);
  });

  it('undo leaves a relationship gone silently when its other endpoint was deleted meanwhile', async () => {
    server = withChildren({ relationships: [relationship(R, A2, B)] });
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [A]));
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    history.undo();
    // Someone else deletes the other endpoint before the undo arrives: the server drops the relationship.
    server.commitOther([{ type: 'DELETE_TOPIC', topicId: B, expectedVersion: 1, payload: {} }]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(types(1).at(-1)).toBe('RESTORE_RELATIONSHIP');
    expect(server.topics.get(A2)?.deletedAt).toBeNull();
    expect(server.relationships.get(R)?.deletedAt).not.toBeNull();
    expect(store().topics[A2]).toBeDefined();
    expect(store().topics[B]).toBeUndefined();
    expect(store().relationships[R]).toBeUndefined();
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('undo sends no relationship whose other endpoint someone else deleted before the undo', async () => {
    server = withChildren({ relationships: [relationship(R, A2, B)] });
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [A]));
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    server.commitOther([{ type: 'DELETE_TOPIC', topicId: B, expectedVersion: 1, payload: {} }]);
    await sync.pull();
    expect(store().topics[B]).toBeUndefined();

    expect(history.undo()).toBe('applied');
    expect(store().topics[A2]).toBeDefined();
    expect(store().relationships[R]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(types(1).every((type) => type === 'RESTORE_TOPIC')).toBe(true);
    expect(server.topics.get(A2)?.deletedAt).toBeNull();
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('a boundary member dragged to another parent shrinks the boundary; undo brings both back', async () => {
    server = withChildren({ boundaries: [boundary(G, A, [C1, C2], { title: 'Scope' })] });
    const { sync } = connect();
    store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 0 })!);
    expect(store().boundaries[G]?.memberIds).toEqual([C1]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    // The server shrinks the boundary itself.
    expect(types(0)).toEqual(['MOVE_TOPIC']);
    expect(server.boundaries.get(G)).toMatchObject({ memberIds: [C1], version: 2 });
    expect(store().boundaries[G]).toMatchObject({ memberIds: [C1], version: 2 });

    expect(history.undo()).toBe('applied');
    expect(store().topics[C2]?.parentId).toBe(A);
    expect(store().boundaries[G]?.memberIds).toEqual([C1, C2]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent[1]!.operations).toEqual([
      expect.objectContaining({ type: 'MOVE_TOPIC', topicId: C2 }),
      {
        type: 'UPDATE_BOUNDARY',
        boundaryId: G,
        expectedVersion: 2,
        payload: { changes: { memberIds: [C1, C2] } },
      },
    ]);
    expect(server.boundaries.get(G)?.memberIds).toEqual([C1, C2]);
    expect(store().boundaries[G]?.memberIds).toEqual([C1, C2]);
    expect(sync.unsaved).toBe(false);
  });

  it('Enter inside a boundary keeps the boundary covering all members plus the new topic', async () => {
    server = withChildren({ boundaries: [boundary(G, A, [C1, C2, C3])] });
    const { sync } = connect();
    const fresh = uuid(510);
    store().applyEdit(addSibling(tree(), C1, () => fresh, 'after'));
    expect(store().boundaries[G]?.memberIds).toEqual([C1, fresh, C2, C3]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    // The server lets the new topic join itself (S12): nothing but the add is sent.
    expect(types(0)).toEqual(['ADD_TOPIC']);
    expect(server.boundaries.get(G)).toMatchObject({ memberIds: [C1, fresh, C2, C3], version: 2 });
    expect(store().boundaries[G]).toMatchObject({ memberIds: [C1, fresh, C2, C3], version: 2 });

    // Undo removes the topic again; the boundary keeps the old members.
    expect(history.undo()).toBe('applied');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.boundaries.get(G)?.memberIds).toEqual([C1, C2, C3]);
    expect(store().boundaries[G]?.memberIds).toEqual([C1, C2, C3]);
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('inserting a parent over an inner summary member keeps the summary; undo restores the members', async () => {
    server = withChildren({ summaries: [summary(S, A, [C1, C2, C3], T)] });
    server.topics.set(T, topic(T, A, 'a0', { summaryId: S }));
    const { sync } = connect();
    const inserted = uuid(511);
    store().applyEdit(insertParent(tree(), C2, () => inserted));
    expect(store().summaries[S]?.memberIds).toEqual([C1, inserted, C3]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(types(0)).toEqual(['ADD_TOPIC', 'MOVE_TOPIC']);
    expect(server.summaries.get(S)).toMatchObject({ memberIds: [C1, inserted, C3], version: 2 });
    expect(store().summaries[S]).toMatchObject({ memberIds: [C1, inserted, C3], version: 2 });

    expect(history.undo()).toBe('applied');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.summaries.get(S)?.memberIds).toEqual([C1, C2, C3]);
    expect(store().summaries[S]?.memberIds).toEqual([C1, C2, C3]);
    expect(store().topics[C2]?.parentId).toBe(A);
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  // The new parent shares the wrapped member's order key: ids on both sides of the members exercise the tiebreak.
  it.each(
    [
      { name: 'first', members: [C1, C2, C3], wrapped: C1, after: (p: string) => [p, C2, C3] },
      { name: 'last', members: [C1, C2, C3], wrapped: C3, after: (p: string) => [C1, C2, p] },
      { name: 'only', members: [C2], wrapped: C2, after: (p: string) => [p] },
    ].flatMap((c) => [
      { ...c, order: 'a lower', inserted: uuid(5) },
      { ...c, order: 'a higher', inserted: uuid(512) },
    ]),
  )(
    'inserting a parent ($order id) over the $name boundary member puts it in its place (S12b); undo unwraps (S12c), redo',
    async ({ members, wrapped, after, inserted }) => {
      server = withChildren({ boundaries: [boundary(G, A, members)] });
      const { sync } = connect();
      store().applyEdit(insertParent(tree(), wrapped, () => inserted));
      expect(store().boundaries[G]?.memberIds).toEqual(after(inserted));
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

      // The server puts the new parent in the member's place itself: nothing but the topic operations is sent.
      expect(types(0)).toEqual(['ADD_TOPIC', 'MOVE_TOPIC']);
      expect(server.boundaries.get(G)).toMatchObject({ memberIds: after(inserted), version: 2 });
      expect(store().boundaries[G]).toMatchObject({ memberIds: after(inserted), version: 2 });

      expect(history.undo()).toBe('applied');
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
      // The server lets the unwrapped member take the deleted parent's place itself (S12c).
      expect(types(1)).toEqual(['MOVE_TOPIC', 'DELETE_TOPIC']);
      expect(server.boundaries.get(G)).toMatchObject({ deletedAt: null, memberIds: members });
      expect(store().boundaries[G]?.memberIds).toEqual(members);
      expect(store().topics[wrapped]?.parentId).toBe(A);

      expect(history.redo()).toBe('applied');
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
      expect(server.boundaries.get(G)).toMatchObject({
        deletedAt: null,
        memberIds: after(inserted),
      });
      expect(store().boundaries[G]?.memberIds).toEqual(after(inserted));
      expect(store().topics[wrapped]?.parentId).toBe(inserted);
      expect(conflicts).toEqual([]);
      expect(sync.unsaved).toBe(false);
    },
  );

  it('inserting a parent over the only summary member keeps the summary and its topic subtree (S12b)', async () => {
    const child = uuid(513);
    server = withChildren({ summaries: [summary(S, A, [C2], T)] });
    server.topics.set(T, topic(T, A, 'a0', { summaryId: S }));
    server.topics.set(child, topic(child, T, 'a0'));
    const { sync } = connect();
    const inserted = uuid(514);
    store().applyEdit(insertParent(tree(), C2, () => inserted));
    expect(store().summaries[S]?.memberIds).toEqual([inserted]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(types(0)).toEqual(['ADD_TOPIC', 'MOVE_TOPIC']);
    expect(server.summaries.get(S)).toMatchObject({ deletedAt: null, memberIds: [inserted] });
    expect(server.topics.get(T)?.deletedAt).toBeNull();
    expect(server.topics.get(child)?.deletedAt).toBeNull();
    expect(store().topics[child]?.parentId).toBe(T);

    expect(history.undo()).toBe('applied');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.summaries.get(S)).toMatchObject({ deletedAt: null, memberIds: [C2] });
    expect(store().summaries[S]?.memberIds).toEqual([C2]);
    expect(server.topics.get(child)?.deletedAt).toBeNull();

    expect(history.redo()).toBe('applied');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.summaries.get(S)).toMatchObject({ deletedAt: null, memberIds: [inserted] });
    expect(store().summaries[S]?.memberIds).toEqual([inserted]);
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('a boundary whose last member is dragged away disappears; undo restores it', async () => {
    server = withChildren({ boundaries: [boundary(G, A, [C2])] });
    const { sync } = connect();
    store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 0 })!);
    expect(store().boundaries[G]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(types(0)).toEqual(['MOVE_TOPIC']);
    expect(server.boundaries.get(G)?.deletedAt).not.toBeNull();

    history.undo();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(types(1)).toEqual(['RESTORE_BOUNDARY', 'MOVE_TOPIC']);
    expect(server.boundaries.get(G)).toMatchObject({ deletedAt: null, memberIds: [C2] });
    expect(store().boundaries[G]?.memberIds).toEqual([C2]);
    expect(sync.unsaved).toBe(false);
  });

  it('a range the server normalised is taken over silently', async () => {
    server = withChildren();
    const { sync } = connect();
    store().applyEdit(addBoundary(tree(), [C1, C2], G)!);
    // Someone else moves C2 away before the add arrives.
    server.commitOther([
      {
        type: 'MOVE_TOPIC',
        topicId: C2,
        expectedVersion: 1,
        payload: { parentId: B, orderKey: 'a0', side: null, floatingPosition: null },
      },
    ]);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.boundaries.get(G)?.memberIds).toEqual([C1]);
    expect(store().boundaries[G]?.memberIds).toEqual([C1]);
    expect(store().topics[C2]?.parentId).toBe(B);
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('deleting a summary topic sends DELETE_SUMMARY only; undo sends RESTORE_SUMMARY, then the children', async () => {
    server = withChildren();
    const { sync } = connect();
    store().applyEdit(addSummary(tree(), [C1, C2], S, T)!);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    store().applyEdit(addChild(tree(), T, () => uuid(502)));
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent).toHaveLength(2);

    store().applyEdit(removeTopics(tree(), [T]));
    expect(store().summaries[S]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent[2]!.operations).toEqual([
      { type: 'DELETE_SUMMARY', summaryId: S, expectedVersion: 1, payload: {} },
    ]);
    expect(server.topics.get(uuid(502))?.deletedAt).not.toBeNull();

    history.undo();
    expect(store().summaries[S]).toBeDefined();
    expect(store().topics[uuid(502)]?.parentId).toBe(T);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    // Never RESTORE_TOPIC of the summary topic together with RESTORE_SUMMARY.
    expect(types(3)).toEqual(['RESTORE_SUMMARY']);
    expect(server.sent[4]!.operations).toEqual([
      expect.objectContaining({ type: 'RESTORE_TOPIC', topicId: uuid(502) }),
    ]);
    expect(server.topics.get(uuid(502))?.deletedAt).toBeNull();
    expect(server.topics.get(T)?.deletedAt).toBeNull();
    expect(sync.unsaved).toBe(false);
  });

  it('a summary whose members are all deleted goes with them, without operations of its own', async () => {
    server = withChildren({ summaries: [summary(S, A, [C1], T)] });
    server.topics.set(T, topic(T, A, 'a0', { summaryId: S, title: 'Sum' }));
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [C1]));
    expect(store().summaries[S]).toBeUndefined();
    expect(store().topics[T]).toBeUndefined();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['DELETE_TOPIC']]);
    expect(server.summaries.get(S)?.deletedAt).not.toBeNull();
    expect(server.topics.get(T)?.deletedAt).not.toBeNull();
    expect(sync.unsaved).toBe(false);
  });

  it('sends relationship and boundary edits as updates with the confirmed versions', async () => {
    server = withChildren({
      relationships: [relationship(R, C1, B)],
      boundaries: [boundary(G, A, [C1, C2])],
    });
    connect();
    store().updateRelationship(R, { label: 'Blocks', endArrow: 'NONE' });
    store().renameBoundary(G, 'Phase 1');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent[0]!.operations).toEqual([
      {
        type: 'UPDATE_BOUNDARY',
        boundaryId: G,
        expectedVersion: 1,
        payload: { changes: { title: 'Phase 1' } },
      },
      {
        type: 'UPDATE_RELATIONSHIP',
        relationshipId: R,
        expectedVersion: 1,
        payload: { changes: { label: 'Blocks', endArrow: 'NONE' } },
      },
    ]);
    expect(store().relationships[R]?.version).toBe(2);
    history.undo();
    history.undo();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.relationships.get(R)).toMatchObject({ label: '', endArrow: 'ARROW' });
    expect(server.boundaries.get(G)?.title).toBe('');
  });

  it('orders a batch: topic adds, range adds, relationship adds, updates, then deletes', async () => {
    server = withChildren({
      relationships: [relationship(R, C1, B)],
      boundaries: [boundary(G, A, [C3])],
    });
    connect();
    const X = uuid(600);
    store().applyEdit(addChild(tree(), B, () => X));
    store().applyEdit({
      ranges: { add: [{ id: uuid(601), kind: 'BOUNDARY', parentTopicId: B, memberIds: [X] }] },
      relationships: {
        add: [
          {
            id: uuid(602),
            fromTopicId: X,
            toTopicId: C2,
            controls: [
              { dx: 0, dy: 0 },
              { dx: 0, dy: 0 },
            ],
          },
        ],
        remove: [R],
      },
      select: X,
      edit: false,
    });
    store().rename(C2, 'Renamed');
    store().applyEdit({ ranges: { remove: [G] }, select: X, edit: false });
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(types(0)).toEqual([
      'ADD_TOPIC',
      'ADD_BOUNDARY',
      'ADD_RELATIONSHIP',
      'UPDATE_TOPIC',
      'DELETE_RELATIONSHIP',
      'DELETE_BOUNDARY',
    ]);
    expect(conflicts).toEqual([]);
  });

  it('a relationship conflict takes the server state and keeps the rest', async () => {
    server = withChildren({ relationships: [relationship(R, C1, B)] });
    connect();
    server.commitOther([
      {
        type: 'UPDATE_RELATIONSHIP',
        relationshipId: R,
        expectedVersion: 1,
        payload: { changes: { label: 'Theirs' } },
      },
    ]);
    store().updateRelationship(R, { label: 'Mine' });
    store().rename(C1, 'Kept');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(store().relationships[R]?.label).toBe('Theirs');
    expect(server.topics.get(C1)?.title).toBe('Kept');
    expect(conflicts.map((c) => c.message)).toEqual([CONFLICT_MESSAGE]);
  });

  it('a rejected relationship or summary is undone; the rest of the batch is saved', async () => {
    server = withChildren();
    server.relationshipLimit = 0;
    server.topicLimit = 8;
    const { sync } = connect();
    store().applyEdit({
      relationships: {
        add: [
          {
            id: R,
            fromTopicId: C1,
            toTopicId: B,
            controls: [
              { dx: 0, dy: 0 },
              { dx: 0, dy: 0 },
            ],
          },
        ],
      },
      select: C1,
      edit: false,
    });
    store().applyEdit(addSummary(tree(), [C2, C3], S, T)!);
    store().rename(T, 'Lost summary');
    store().rename(C1, 'Saved');
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.topics.get(C1)?.title).toBe('Saved');
    expect(server.relationships.has(R)).toBe(false);
    expect(server.summaries.has(S)).toBe(false);
    expect(store().relationships[R]).toBeUndefined();
    expect(store().summaries[S]).toBeUndefined();
    expect(store().topics[T]).toBeUndefined();
    expect(conflicts).toEqual([{ message: REJECTED_MESSAGE, lost: 'Lost summary' }]);
    expect(sync.unsaved).toBe(false);
  });

  describe('a rejected topic operation takes back the structure the store derived from it', () => {
    /** The next batch is rejected for one of its operations (not a version conflict). */
    const rejectNext = () =>
      server.failures.push(
        new ApiError(422, 'VALIDATION_FAILED', 'Refused', [], undefined, 'REFUSED_FOR_TEST', {}),
      );

    it('a boundary shrunk by a rejected move gets its members back', async () => {
      server = withChildren({ boundaries: [boundary(G, A, [C1, C2], { title: 'Scope' })] });
      const { sync } = connect();
      store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 0 })!);
      expect(store().boundaries[G]?.memberIds).toEqual([C1]);
      rejectNext();
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

      // Only the move was sent (the server would have shrunk the boundary itself); it was rejected.
      expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['MOVE_TOPIC']]);
      expect(store().topics[C2]?.parentId).toBe(A);
      expect(store().boundaries[G]).toMatchObject({ memberIds: [C1, C2], version: 1 });
      expect(server.boundaries.get(G)).toMatchObject({ memberIds: [C1, C2], version: 1 });
      expect(conflicts.map((c) => c.message)).toEqual([REJECTED_MESSAGE]);
      expect(sync.unsaved).toBe(false);
    });

    it('a boundary shrunk by a conflicting move gets its members back', async () => {
      server = withChildren({ boundaries: [boundary(G, A, [C1, C2], { title: 'Scope' })] });
      const { sync } = connect();
      // Changed by someone else; this tab has not pulled it yet.
      server.commitOther([
        {
          type: 'UPDATE_TOPIC',
          topicId: C2,
          expectedVersion: 1,
          payload: { changes: { title: 'Theirs' } },
        },
      ]);
      store().applyEdit(moveTo(tree(), C2, { parentId: B, index: 0 })!);
      expect(store().boundaries[G]?.memberIds).toEqual([C1]);
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

      expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['MOVE_TOPIC']]);
      expect(store().topics[C2]).toMatchObject({ parentId: A, title: 'Theirs' });
      expect(store().boundaries[G]).toMatchObject({ memberIds: [C1, C2], version: 1 });
      expect(conflicts.map((c) => c.message)).toEqual([CONFLICT_MESSAGE]);
      expect(sync.unsaved).toBe(false);
    });

    it('a relationship dropped with a topic whose delete was rejected comes back', async () => {
      server = withChildren({ relationships: [relationship(R, C1, B, { label: 'Link' })] });
      const { sync } = connect();
      store().applyEdit(removeTopics(tree(), [C1]));
      expect(store().relationships[R]).toBeUndefined();
      rejectNext();
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

      expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['DELETE_TOPIC']]);
      expect(store().topics[C1]).toBeDefined();
      expect(store().relationships[R]).toMatchObject({ label: 'Link', version: 1 });
      expect(sync.unsaved).toBe(false);
    });

    it('a summary deleted with its last member, whose delete was rejected, comes back with its summary topic', async () => {
      server = withChildren({ summaries: [summary(S, A, [C1], T)] });
      server.topics.set(T, topic(T, A, 'a0', { title: 'Total', summaryId: S }));
      const { sync } = connect();
      store().applyEdit(removeTopics(tree(), [C1]));
      expect(store().summaries[S]).toBeUndefined();
      expect(store().topics[T]).toBeUndefined();
      rejectNext();
      await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

      // Neither the summary nor its topic is sent: the server deletes them with their last member.
      expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['DELETE_TOPIC']]);
      expect(store().topics[C1]).toBeDefined();
      expect(store().summaries[S]).toMatchObject({ memberIds: [C1], version: 1 });
      expect(store().topics[T]).toMatchObject({ title: 'Total', summaryId: S });
      expect(sync.unsaved).toBe(false);
    });
  });

  it('a rejected summary delete brings back the summary with its topic; the topic delete is not sent', async () => {
    server = withChildren({ summaries: [summary(S, A, [C1], T)] });
    server.topics.set(T, topic(T, A, 'a0', { title: 'Total', summaryId: S }));
    const { sync } = connect();
    store().applyEdit(removeTopics(tree(), [T]));
    expect(store().summaries[S]).toBeUndefined();
    server.failures.push(
      new ApiError(422, 'VALIDATION_FAILED', 'Refused', [], undefined, 'REFUSED_FOR_TEST', {}),
    );
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['DELETE_SUMMARY']]);
    expect(server.summaries.get(S)?.deletedAt).toBeNull();
    expect(server.topics.get(T)?.deletedAt).toBeNull();
    expect(store().summaries[S]).toMatchObject({ memberIds: [C1], version: 1 });
    expect(store().topics[T]).toMatchObject({ title: 'Total', summaryId: S });
    expect(conflicts.map((c) => c.message)).toEqual([REJECTED_MESSAGE]);
    expect(sync.unsaved).toBe(false);
  });

  it('leftovers whose cause was never sent take the server state after the batch result (no conflict)', async () => {
    server = withChildren({ summaries: [summary(S, A, [C1], T)] });
    server.topics.set(T, topic(T, A, 'a0', { title: 'Total', summaryId: S }));
    const { sync } = connect();
    // Deleting the summary topic deletes its summary locally: DELETE_SUMMARY would carry both.
    store().applyEdit(removeTopics(tree(), [T]));
    store().rename(B, 'Renamed');
    // Meanwhile someone else moved the only member away: the server deleted the summary and its topic itself.
    server.commitOther([
      {
        type: 'MOVE_TOPIC',
        topicId: C1,
        expectedVersion: 1,
        payload: { parentId: B, orderKey: 'a0', side: null, floatingPosition: null },
      },
    ]);
    await sync.pull();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);

    // The summary needs nothing (its normalisation is predicted); its topic waits for it and is settled from the
    // server state once nothing else is left to send, instead of a DELETE_TOPIC that would conflict.
    expect(server.sent.map((b) => b.operations.map((op) => op.type))).toEqual([['UPDATE_TOPIC']]);
    expect(store().summaries[S]).toBeUndefined();
    expect(store().topics[T]).toBeUndefined();
    expect(store().topics[C1]?.parentId).toBe(B);
    expect(store().topics[B]?.title).toBe('Renamed');
    expect(conflicts).toEqual([]);
    expect(sync.unsaved).toBe(false);
  });

  it('detaches a topic as a floating topic and moves it', async () => {
    server = withChildren();
    connect();
    store().applyEdit(detach(tree(), C1, { x: 300, y: -200 })!);
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent[0]!.operations).toEqual([
      {
        type: 'MOVE_TOPIC',
        topicId: C1,
        expectedVersion: 1,
        payload: {
          parentId: null,
          orderKey: 'a1',
          side: null,
          floatingPosition: { x: 300, y: -200 },
        },
      },
    ]);
    expect(server.topics.get(C1)).toMatchObject({
      parentId: null,
      floatingPosition: { x: 300, y: -200 },
    });

    history.undo();
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.topics.get(C1)).toMatchObject({ parentId: A, floatingPosition: null });
  });
  it('creates a floating topic in one batch: ADD_TOPIC under the root, then MOVE_TOPIC detaching it', async () => {
    const { sync } = connect();
    const F = uuid(400);
    const position = { x: 120, y: -80 };
    store().restoreStates(
      new Map([[F, topic(F, null, 'a5', { title: 'Floating', floatingPosition: position })]]),
    );
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0]!.operations).toEqual([
      {
        type: 'ADD_TOPIC',
        topicId: F,
        payload: { parentId: BOARD, orderKey: 'a5', side: 'RIGHT', title: 'Floating' },
      },
      {
        type: 'MOVE_TOPIC',
        topicId: F,
        expectedVersion: 1,
        payload: { parentId: null, orderKey: 'a5', side: null, floatingPosition: position },
      },
    ]);
    expect(server.topics.get(F)).toMatchObject({
      parentId: null,
      side: null,
      floatingPosition: position,
      version: 2,
    });
    expect(store().topics[F]).toMatchObject({
      parentId: null,
      floatingPosition: position,
      version: 2,
    });
    expect(sync.unsaved).toBe(false);
    expect(conflicts).toEqual([]);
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
  describe('an add saved earlier whose response was lost (then deleted by someone else) is recovered', () => {
    const SAVED_AT = '2026-12-02T10:00:00.000Z';
    const oldTab = (entry: Partial<QueueEntry>): QueueEntry => ({
      boardId: BOARD,
      userId: USER,
      clientId: 'old-tab',
      inFlight: null,
      dirty: {},
      updatedAt: SAVED_AT,
      ...entry,
    });
    const sentTypes = () => server.sent.flatMap((b) => b.operations.map((op) => op.type));

    it('RELATIONSHIP_EXISTS: the retried add restores and updates the relationship', async () => {
      const R = uuid(310);
      const { id, boardId, version, createdAt, updatedAt, deletedAt, ...payload } = relationship(
        R,
        A1,
        B,
      );
      void [id, boardId, version, createdAt, updatedAt, deletedAt];
      server.commitOther([{ type: 'ADD_RELATIONSHIP', relationshipId: R, payload }]);
      server.commitOther([
        { type: 'DELETE_RELATIONSHIP', relationshipId: R, expectedVersion: 1, payload: {} },
      ]);
      await queue().save(
        oldTab({ relationships: { [R]: relationship(R, A1, B, { label: 'Mine' }) } }),
      );

      const { sync } = connect(queue());
      await eventually(() => expect(server.relationships.get(R)?.label).toBe('Mine'));
      await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
      expect(server.relationships.get(R)?.deletedAt).toBeNull();
      expect(sentTypes()).toEqual([
        'ADD_RELATIONSHIP',
        'RESTORE_RELATIONSHIP',
        'UPDATE_RELATIONSHIP',
      ]);
      expect(store().relationships[R]).toMatchObject({
        label: 'Mine',
        version: server.relationships.get(R)!.version,
      });
      expect(sync.unsaved).toBe(false);
      expect(conflicts).toEqual([]);
    });

    it('RELATIONSHIP_EXISTS for an adopted in-flight add puts the relationship back and restores it', async () => {
      const R = uuid(311);
      const { id, boardId, version, createdAt, updatedAt, deletedAt, ...payload } = relationship(
        R,
        A1,
        B,
      );
      void [id, boardId, version, createdAt, updatedAt, deletedAt];
      server.commitOther([{ type: 'ADD_RELATIONSHIP', relationshipId: R, payload }]);
      server.commitOther([
        { type: 'DELETE_RELATIONSHIP', relationshipId: R, expectedVersion: 1, payload: {} },
      ]);
      await queue().save(
        oldTab({
          inFlight: {
            operationId: crypto.randomUUID(),
            boardId: BOARD,
            clientId: 'old-tab',
            baseRevision: '1',
            operations: [
              {
                type: 'ADD_RELATIONSHIP',
                relationshipId: R,
                payload: { ...payload, label: 'Mine' },
              },
            ],
          },
        }),
      );

      const { sync } = connect(queue());
      await eventually(() => expect(server.relationships.get(R)?.label).toBe('Mine'));
      await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
      expect(server.relationships.get(R)?.deletedAt).toBeNull();
      expect(sentTypes()).toEqual([
        'ADD_RELATIONSHIP',
        'RESTORE_RELATIONSHIP',
        'UPDATE_RELATIONSHIP',
      ]);
      expect(store().relationships[R]).toMatchObject({
        label: 'Mine',
        version: server.relationships.get(R)!.version,
      });
      expect(sync.unsaved).toBe(false);
      expect(conflicts).toEqual([]);
    });

    it('RANGE_EXISTS: the retried boundary add restores and updates the boundary', async () => {
      const D = uuid(320);
      server.commitOther([
        {
          type: 'ADD_BOUNDARY',
          boundaryId: D,
          payload: { parentTopicId: A, memberIds: [A1], title: '' },
        },
      ]);
      server.commitOther([
        { type: 'DELETE_BOUNDARY', boundaryId: D, expectedVersion: 1, payload: {} },
      ]);
      await queue().save(oldTab({ boundaries: { [D]: boundary(D, A, [A1], { title: 'Mine' }) } }));

      const { sync } = connect(queue());
      await eventually(() => expect(server.boundaries.get(D)?.title).toBe('Mine'));
      await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
      expect(server.boundaries.get(D)?.deletedAt).toBeNull();
      expect(sentTypes()).toEqual(['ADD_BOUNDARY', 'RESTORE_BOUNDARY', 'UPDATE_BOUNDARY']);
      expect(store().boundaries[D]).toMatchObject({
        title: 'Mine',
        version: server.boundaries.get(D)!.version,
      });
      expect(sync.unsaved).toBe(false);
      expect(conflicts).toEqual([]);
    });

    it('RANGE_EXISTS: the retried summary add restores the summary with its topic', async () => {
      const S = uuid(330);
      const T = uuid(331);
      server.commitOther([
        {
          type: 'ADD_SUMMARY',
          summaryId: S,
          payload: { parentTopicId: A, memberIds: [A1], topicId: T, title: 'Saved' },
        },
      ]);
      server.commitOther([
        { type: 'DELETE_SUMMARY', summaryId: S, expectedVersion: 1, payload: {} },
      ]);
      await queue().save(
        oldTab({
          dirty: { [T]: topic(T, A, 'a0', { title: 'Mine', summaryId: S }) },
          summaries: { [S]: summary(S, A, [A1], T) },
        }),
      );

      const { sync } = connect(queue());
      await eventually(() => expect(server.topics.get(T)?.title).toBe('Mine'));
      await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
      expect(server.summaries.get(S)?.deletedAt).toBeNull();
      expect(server.topics.get(T)?.deletedAt).toBeNull();
      expect(sentTypes()).toEqual(['ADD_SUMMARY', 'RESTORE_SUMMARY', 'UPDATE_TOPIC']);
      expect(store().summaries[S]).toMatchObject({ version: server.summaries.get(S)!.version });
      expect(store().topics[T]).toMatchObject({
        title: 'Mine',
        version: server.topics.get(T)!.version,
      });
      expect(sync.unsaved).toBe(false);
      expect(conflicts).toEqual([]);
    });
  });

  it('offline queue round-trips dirty relationships', async () => {
    const R = uuid(300);
    const tab = connect(queue());
    server.failures.push(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    store().applyEdit({
      relationships: {
        add: [
          {
            id: R,
            fromTopicId: A1,
            toTopicId: B,
            controls: [
              { dx: 10, dy: 0 },
              { dx: -10, dy: 0 },
            ],
          },
        ],
      },
      select: A1,
      edit: false,
    });
    await vi.advanceTimersByTimeAsync(PAST_DEBOUNCE);
    await eventually(() => expect(server.apply).toHaveBeenCalledTimes(1));
    await eventually(() => expect(useSyncStore.getState().status).toBe('retrying'));
    // Edited again while the add waits for its retry.
    store().updateRelationship(R, { label: 'Offline label' });
    await vi.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 1);
    await eventually(async () => {
      const [entry] = await stored();
      expect(entry?.inFlight?.operations).toEqual([
        expect.objectContaining({ type: 'ADD_RELATIONSHIP', relationshipId: R }),
      ]);
      expect(entry?.relationships?.[R]?.label).toBe('Offline label');
    });
    await closeOffline(tab);

    connect(queue());
    await eventually(() => expect(server.relationships.get(R)?.label).toBe('Offline label'));
    await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
    expect(server.sent.flatMap((b) => b.operations.map((op) => op.type))).toEqual([
      'ADD_RELATIONSHIP',
      'ADD_RELATIONSHIP',
      'ADD_RELATIONSHIP',
      'UPDATE_RELATIONSHIP',
    ]);
    expect(store().relationships[R]).toMatchObject({
      label: 'Offline label',
      version: server.relationships.get(R)!.version,
    });
    await eventually(async () => expect(await stored()).toEqual([]));
    expect(conflicts).toEqual([]);
  });

  it('adopts a queue written by MM2 (no structure records, topics without summaryId or floatingPosition)', async () => {
    const { summaryId, floatingPosition, ...mm2 } = topic(B, BOARD, 'a1', {
      side: 'LEFT',
      title: 'Renamed in MM2',
    });
    void [summaryId, floatingPosition];
    await queue().save({
      boardId: BOARD,
      userId: USER,
      clientId: 'mm2-tab',
      inFlight: null,
      dirty: { [B]: mm2 as MindMapTopic, [A2]: null },
      updatedAt: '2026-12-02T10:00:00.000Z',
    });

    const { sync } = connect(queue());
    await eventually(() => expect(server.topics.get(B)?.title).toBe('Renamed in MM2'));
    await eventually(() => expect(useSyncStore.getState().status).toBe('saved'));
    expect(server.sent.flatMap((b) => b.operations)).toEqual([
      expect.objectContaining({
        type: 'UPDATE_TOPIC',
        topicId: B,
        payload: { changes: { title: 'Renamed in MM2' } },
      }),
      expect.objectContaining({ type: 'DELETE_TOPIC', topicId: A2 }),
    ]);
    expect(store().topics[B]).toMatchObject({ summaryId: null, floatingPosition: null });
    expect(store().topics[A2]).toBeUndefined();
    expect(sync.unsaved).toBe(false);
    expect(conflicts).toEqual([]);
    await eventually(async () => expect(await stored()).toEqual([]));
  });
});
