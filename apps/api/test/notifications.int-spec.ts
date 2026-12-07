import { randomUUID } from 'node:crypto';

import type { NotificationList, UnreadNotificationsCount } from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Notifications (HTTP + PostgreSQL)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  /** Inserts a USER_MENTION notification; `minutesAgo` orders them (larger = older). */
  async function seed(user: TestUser, minutesAgo: number, read = false): Promise<string> {
    const id = randomUUID();
    const data = JSON.stringify({
      boardId: randomUUID(),
      boardName: 'Board',
      threadId: randomUUID(),
      commentId: randomUUID(),
      excerpt: 'hi',
    });
    await t.sql(
      `INSERT INTO notifications (id, user_id, type, actor_id, actor_name, data, source_event_id, created_at, read_at)
       VALUES ('${id}', '${user.id}', 'USER_MENTION', '${randomUUID()}', 'Ann', '${data}', '${randomUUID()}',
         now() - interval '${minutesAgo} minutes', ${read ? 'now()' : 'NULL'})`,
    );
    return id;
  }

  it('lists newest first, pages with a cursor and filters unread', async () => {
    const user = await signUp(t.app);
    const oldest = await seed(user, 30);
    const middle = await seed(user, 20, true);
    const newest = await seed(user, 10);

    const first = bodyOf<NotificationList>(await user.get('/notifications?limit=2').expect(200));
    expect(first.items.map((n) => n.id)).toEqual([newest, middle]);
    expect(first.items[1]?.read).toBe(true);
    expect(first.items[0]?.actor?.displayName).toBe('Ann');
    expect(first.nextCursor).toBe(middle);

    const second = bodyOf<NotificationList>(
      await user.get(`/notifications?limit=2&cursor=${first.nextCursor}`).expect(200),
    );
    expect(second.items.map((n) => n.id)).toEqual([oldest]);
    expect(second.nextCursor).toBeNull();

    const unread = bodyOf<NotificationList>(
      await user.get('/notifications?unreadOnly=true').expect(200),
    );
    expect(unread.items.map((n) => n.id)).toEqual([newest, oldest]);
  });

  it('rejects an invalid query', async () => {
    const user = await signUp(t.app);
    await user.get('/notifications?limit=0').expect(400);
  });

  it('counts unread notifications of the caller only', async () => {
    const [a, b] = await Promise.all([signUp(t.app), signUp(t.app)]);
    await seed(a, 3);
    await seed(a, 2);
    await seed(a, 1, true);
    await seed(b, 1);
    expect(
      bodyOf<UnreadNotificationsCount>(await a.get('/notifications/unread-count').expect(200)),
    ).toEqual({
      count: 2,
    });
  });

  it('marks one notification read', async () => {
    const [a, b] = await Promise.all([signUp(t.app), signUp(t.app)]);
    const mine = await seed(a, 2);
    const other = await seed(b, 1);
    await a.patch(`/notifications/${mine}/read`).expect(204);
    expect(
      await t.sql(`SELECT read_at IS NOT NULL FROM notifications WHERE id = '${mine}'`),
    ).toEqual(['t']);
    expect(
      await t.sql(`SELECT read_at IS NOT NULL FROM notifications WHERE id = '${other}'`),
    ).toEqual(['f']);
  });

  it('returns 404 for another user id on read and delete', async () => {
    const [a, b] = await Promise.all([signUp(t.app), signUp(t.app)]);
    const other = await seed(b, 1);
    const read = await a.patch(`/notifications/${other}/read`).expect(404);
    expect(errorOf(read).reason).toBe('NOTIFICATION_NOT_FOUND');
    const del = await a.delete(`/notifications/${other}`).expect(404);
    expect(errorOf(del).reason).toBe('NOTIFICATION_NOT_FOUND');
    expect(await t.sql(`SELECT count(*) FROM notifications WHERE id = '${other}'`)).toEqual(['1']);
  });

  it('marks all read for the caller only', async () => {
    const [a, b] = await Promise.all([signUp(t.app), signUp(t.app)]);
    await seed(a, 2);
    await seed(a, 1);
    await seed(b, 1);
    await a.post('/notifications/read-all').expect(204);
    expect(
      await t.sql(
        `SELECT count(*) FROM notifications WHERE user_id = '${a.id}' AND read_at IS NULL`,
      ),
    ).toEqual(['0']);
    expect(
      await t.sql(
        `SELECT count(*) FROM notifications WHERE user_id = '${b.id}' AND read_at IS NULL`,
      ),
    ).toEqual(['1']);
  });

  it('deletes the caller notification', async () => {
    const user = await signUp(t.app);
    const id = await seed(user, 1);
    await user.delete(`/notifications/${id}`).expect(204);
    expect(await t.sql(`SELECT count(*) FROM notifications WHERE id = '${id}'`)).toEqual(['0']);
  });

  it('skips rows whose data does not match the contract', async () => {
    const user = await signUp(t.app);
    const good = await seed(user, 5);
    const bad = randomUUID();
    await t.sql(
      `INSERT INTO notifications (id, user_id, type, data, source_event_id, created_at)
       VALUES ('${bad}', '${user.id}', 'USER_MENTION', '{}', '${randomUUID()}', now())`,
    );
    const list = bodyOf<NotificationList>(await user.get('/notifications').expect(200));
    expect(list.items.map((n) => n.id)).toEqual([good]);
  });
});
