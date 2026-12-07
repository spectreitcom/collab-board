import type { Notification as NotificationContract } from '@board/contracts';

import type { Clock, TransactionManager, UserChannel } from '../../../shared/application';
import {
  Notification,
  NotificationNotFoundException,
  type NotificationReadModel,
  type NotificationRepository,
} from '../domain';
import {
  CreateNotificationHandler,
  DeleteNotificationHandler,
  MarkAllNotificationsAsReadHandler,
  MarkNotificationAsReadHandler,
} from './commands';
import { NotificationPusher } from './notification-pusher';

const NOW = new Date('2026-01-01T00:00:00Z');

class FakeStore implements NotificationRepository, NotificationReadModel {
  readonly items = new Map<string, Notification>();

  insertIfAbsent(n: Notification): Promise<boolean> {
    const dup = [...this.items.values()].some(
      (i) => i.sourceEventId === n.sourceEventId && i.userId === n.userId,
    );
    if (!dup) this.items.set(n.id, n);
    return Promise.resolve(!dup);
  }
  findOwned(id: string, userId: string): Promise<Notification | null> {
    const n = this.items.get(id);
    return Promise.resolve(n && n.userId === userId ? n : null);
  }
  save(n: Notification): Promise<void> {
    this.items.set(n.id, n);
    return Promise.resolve();
  }
  delete(id: string): Promise<void> {
    this.items.delete(id);
    return Promise.resolve();
  }
  deleteBySubject(subjectId: string): Promise<string[]> {
    const gone = [...this.items.values()].filter((n) => n.subjectId === subjectId);
    for (const n of gone) this.items.delete(n.id);
    return Promise.resolve([...new Set(gone.map((n) => n.userId))]);
  }
  markAllRead(userId: string, now: Date): Promise<number> {
    let count = 0;
    for (const n of this.items.values()) {
      if (n.userId === userId && !n.readAt) {
        n.markRead(now);
        count++;
      }
    }
    return Promise.resolve(count);
  }
  markReadBySubject(): Promise<string[]> {
    return Promise.resolve([]);
  }
  markReadByTarget(): Promise<number> {
    return Promise.resolve(0);
  }
  list(): Promise<{ items: NotificationContract[]; nextCursor: null }> {
    return Promise.resolve({ items: [], nextCursor: null });
  }
  unreadCount(userId: string): Promise<number> {
    return Promise.resolve(
      [...this.items.values()].filter((n) => n.userId === userId && !n.readAt).length,
    );
  }
  get(id: string): Promise<NotificationContract> {
    return Promise.resolve({
      id,
      type: 'USER_MENTION',
      read: false,
      createdAt: NOW.toISOString(),
      actor: null,
      data: { boardId: 'b', boardName: 'B', threadId: 't', commentId: 'c', excerpt: 'x' },
    });
  }
}

/** Runs work immediately; `afterCommit` callbacks are queued and flushed when the outermost `run` completes. */
class FakeTx implements TransactionManager {
  private queue: Array<() => void | Promise<void>> = [];
  private depth = 0;
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.depth++;
    try {
      const result = await work();
      if (this.depth === 1) {
        const callbacks = this.queue;
        this.queue = [];
        for (const cb of callbacks) await cb();
      }
      return result;
    } catch (error) {
      if (this.depth === 1) this.queue = [];
      throw error;
    } finally {
      this.depth--;
    }
  }
  afterCommit(callback: () => void | Promise<void>): void {
    if (this.depth === 0) void callback();
    else this.queue.push(callback);
  }
}

function setup() {
  const store = new FakeStore();
  const tx = new FakeTx();
  const emitted: Array<{ userId: string; event: string; payload: unknown }> = [];
  const channel: UserChannel = {
    emitToUser: (userId, event, payload) => emitted.push({ userId, event, payload }),
  };
  const clock: Clock = { now: () => NOW };
  const pusher = new NotificationPusher(tx, store, channel);
  return {
    store,
    emitted,
    create: new CreateNotificationHandler(store, tx, clock, pusher),
    markRead: new MarkNotificationAsReadHandler(store, tx, clock, pusher),
    markAll: new MarkAllNotificationsAsReadHandler(store, tx, clock, pusher),
    remove: new DeleteNotificationHandler(store, tx, pusher),
  };
}

const input = (userId = 'u1', sourceEventId = 'e1') => ({
  userId,
  type: 'USER_MENTION' as const,
  actor: null,
  data: {},
  subjectId: 's1',
  sourceEventId,
});

describe('notification commands', () => {
  it('creates a notification and pushes notification:created after commit', async () => {
    const t = setup();
    const id = await t.create.execute({ input: input() });
    expect(id).not.toBeNull();
    expect(t.emitted).toHaveLength(1);
    expect(t.emitted[0]).toMatchObject({
      userId: 'u1',
      event: 'notification:created',
      payload: { unreadCount: 1 },
    });
  });

  it('returns null and does not push for a duplicate source event and user', async () => {
    const t = setup();
    await t.create.execute({ input: input() });
    t.emitted.length = 0;
    expect(await t.create.execute({ input: input() })).toBeNull();
    expect(t.emitted).toHaveLength(0);
    expect(t.store.items.size).toBe(1);
  });

  it('rejects marking a notification of another user as read', async () => {
    const t = setup();
    const id = (await t.create.execute({ input: input('u1') })) as string;
    await expect(t.markRead.execute({ userId: 'u2', notificationId: id })).rejects.toBeInstanceOf(
      NotificationNotFoundException,
    );
  });

  it('marks one as read and pushes the new unread count', async () => {
    const t = setup();
    const id = (await t.create.execute({ input: input() })) as string;
    t.emitted.length = 0;
    await t.markRead.execute({ userId: 'u1', notificationId: id });
    expect(t.emitted).toEqual([
      { userId: 'u1', event: 'notifications:changed', payload: { unreadCount: 0 } },
    ]);
  });

  it('marks all as read and pushes notifications:changed with zero unread', async () => {
    const t = setup();
    await t.create.execute({ input: input('u1', 'e1') });
    await t.create.execute({ input: input('u1', 'e2') });
    t.emitted.length = 0;
    await t.markAll.execute({ userId: 'u1' });
    expect(t.emitted).toEqual([
      { userId: 'u1', event: 'notifications:changed', payload: { unreadCount: 0 } },
    ]);
  });

  it('deletes an owned notification and rejects a notification of another user', async () => {
    const t = setup();
    const id = (await t.create.execute({ input: input() })) as string;
    await expect(t.remove.execute({ userId: 'u2', notificationId: id })).rejects.toBeInstanceOf(
      NotificationNotFoundException,
    );
    t.emitted.length = 0;
    await t.remove.execute({ userId: 'u1', notificationId: id });
    expect(t.store.items.size).toBe(0);
    expect(t.emitted[0]).toMatchObject({ event: 'notifications:changed' });
  });
});
