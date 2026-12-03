import 'fake-indexeddb/auto';

import { DEFAULT_MAP_APPEARANCE } from '@board/contracts';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  BOARD,
  boundary,
  FakeLocks,
  relationship,
  summary,
  topic,
  USER,
  uuid,
} from '../test-fixtures';
import { OfflineQueue, type QueueEntry, queueLockName } from './offline-queue';

const OTHER_BOARD = uuid(900);
const OTHER_USER = uuid(901);

function entry(clientId: string, extra: Partial<QueueEntry> = {}): QueueEntry {
  return {
    boardId: BOARD,
    userId: USER,
    clientId,
    inFlight: null,
    dirty: { [uuid(1)]: topic(uuid(1), BOARD) },
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...extra,
  };
}

let factory: IDBFactory;
let locks: FakeLocks;
const queue = () => new OfflineQueue({ indexedDB: factory, locks });

beforeEach(() => {
  factory = new IDBFactory();
  locks = new FakeLocks();
});

describe('OfflineQueue', () => {
  it('adopts saved queues of the same board and user whose tab is gone', async () => {
    const previous = queue();
    await previous.save(entry('old-tab'));
    await previous.save(entry('other-board', { boardId: OTHER_BOARD }));
    await previous.save(entry('other-user', { userId: OTHER_USER }));
    await previous.save({
      ...entry('old-tab'),
      settings: { layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE, version: 2 },
    });

    const next = queue();
    const adopted = await next.adoptable(BOARD, USER);
    expect(adopted).toEqual([
      {
        ...entry('old-tab'),
        settings: { layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE, version: 2 },
      },
    ]);
    // The adopting tab keeps the lock until the queue is removed.
    expect(locks.isHeld(queueLockName('old-tab'))).toBe(true);
    expect(await queue().adoptable(BOARD, USER)).toEqual([]);

    await next.remove(entry('old-tab'));
    await Promise.resolve();
    expect(locks.isHeld(queueLockName('old-tab'))).toBe(false);
    expect(await queue().adoptable(BOARD, USER)).toEqual([]);
  });

  it('queue locked by another live tab is not adopted', async () => {
    const live = queue();
    live.hold('live-tab');
    await live.save(entry('live-tab'));
    const release = locks.hold(queueLockName('foreign-tab'));
    await live.save(entry('foreign-tab'));

    expect(await queue().adoptable(BOARD, USER)).toEqual([]);

    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await queue().adoptable(BOARD, USER)).map((e) => e.clientId)).toEqual(['foreign-tab']);
  });

  it('releases its own and adopted locks when closed', async () => {
    const q = queue();
    q.hold('mine');
    await q.save(entry('old'));
    await q.adoptable(BOARD, USER);
    expect(locks.isHeld(queueLockName('mine'))).toBe(true);
    expect(locks.isHeld(queueLockName('old'))).toBe(true);

    q.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(locks.isHeld(queueLockName('mine'))).toBe(false);
    expect(locks.isHeld(queueLockName('old'))).toBe(false);
  });

  it('fills in content fields and map appearance missing from queues saved by older editors', async () => {
    const { note, markers, labels, hyperlink, image, style, ...legacy } = topic(uuid(1), BOARD);
    void [note, markers, labels, hyperlink, image, style];
    await queue().save(
      entry('old-tab', {
        dirty: { [uuid(1)]: legacy as QueueEntry['dirty'][string], [uuid(2)]: null },
        settings: { layout: 'ORG_DOWN', version: 2 } as QueueEntry['settings'],
      }),
    );

    expect(await queue().adoptable(BOARD, USER)).toEqual([
      entry('old-tab', {
        dirty: { [uuid(1)]: topic(uuid(1), BOARD), [uuid(2)]: null },
        settings: { layout: 'ORG_DOWN', ...DEFAULT_MAP_APPEARANCE, version: 2 },
      }),
    ]);
  });

  it('round-trips dirty relationships, boundaries and summaries', async () => {
    const saved = entry('old-tab', {
      relationships: { [uuid(10)]: relationship(uuid(10), uuid(1), BOARD), [uuid(11)]: null },
      boundaries: { [uuid(20)]: boundary(uuid(20), BOARD, [uuid(1)], { title: 'Scope' }) },
      summaries: { [uuid(30)]: summary(uuid(30), BOARD, [uuid(1)], uuid(31)) },
    });
    await queue().save(saved);

    expect(await queue().adoptable(BOARD, USER)).toEqual([saved]);
  });

  it('adopts queues written by MM2: topics get no summary and no floating position', async () => {
    const { summaryId, floatingPosition, ...mm2 } = topic(uuid(1), BOARD);
    void [summaryId, floatingPosition];
    await queue().save(
      entry('mm2-tab', { dirty: { [uuid(1)]: mm2 as QueueEntry['dirty'][string] } }),
    );

    const [adopted] = await queue().adoptable(BOARD, USER);
    expect(adopted).toEqual(entry('mm2-tab'));
    expect(adopted?.dirty[uuid(1)]).toMatchObject({ summaryId: null, floatingPosition: null });
    expect(adopted?.relationships).toBeUndefined();
  });

  it('fills in map style settings missing from queues saved by MM2 editors', async () => {
    await queue().save(
      entry('old-tab', {
        settings: {
          layout: 'MAP',
          theme: 'dark',
          branchColoring: 'RAINBOW',
          lineStyle: 'ELBOW',
          version: 3,
        } as QueueEntry['settings'],
      }),
    );

    expect(await queue().adoptable(BOARD, USER)).toEqual([
      entry('old-tab', {
        settings: {
          layout: 'MAP',
          theme: 'dark',
          branchColoring: 'RAINBOW',
          lineStyle: 'ELBOW',
          spacing: 'NORMAL',
          lineWidth: 'NORMAL',
          taperedBranches: false,
          fontFamily: 'SANS',
          backgroundPattern: 'NONE',
          version: 3,
        },
      }),
    ]);
  });

  it('adopts nothing without the Web Locks API', async () => {
    await queue().save(entry('old'));
    expect(
      await new OfflineQueue({ indexedDB: factory, locks: undefined }).adoptable(BOARD, USER),
    ).toEqual([]);
  });
});
