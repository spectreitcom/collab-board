import { randomUUID } from 'node:crypto';

import type { AddressInfo } from 'node:net';

import {
  type Board,
  ClientEvent,
  type CreatedBoardInvitation,
  type CreatedWorkspaceInvitation,
  type Notification,
  type NotificationCreated,
  NotificationCreatedSchema,
  type NotificationList,
  type RealtimeAck,
  NOTIFICATIONS_NAMESPACE,
  REALTIME_PATH,
  ServerEvent,
  type UnreadNotificationsCount,
  type Workspace,
} from '@board/contracts';
import { io, type Socket } from 'socket.io-client';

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

  it('returns 404 for a malformed id on read and delete', async () => {
    const user = await signUp(t.app);
    const read = await user.patch('/notifications/not-a-uuid/read').expect(404);
    expect(errorOf(read).reason).toBe('NOTIFICATION_NOT_FOUND');
    const del = await user.delete('/notifications/not-a-uuid').expect(404);
    expect(errorOf(del).reason).toBe('NOTIFICATION_NOT_FOUND');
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

  describe('created from outbox events', () => {
    async function setup() {
      const [owner, guest, third] = await Promise.all([
        signUp(t.app, 'owner'),
        signUp(t.app, 'guest'),
        signUp(t.app, 'third'),
      ]);
      const workspace = bodyOf<Workspace>(
        await owner.post('/workspaces', { name: 'Team' }).expect(201),
      );
      const board = bodyOf<Board>(
        await owner.post(`/workspaces/${workspace.id}/boards`, { name: 'Plan' }).expect(201),
      );
      await t.drainOutbox();
      return { owner, guest, third, workspace, board };
    }

    const listOf = async (user: TestUser, type?: Notification['type']): Promise<Notification[]> =>
      bodyOf<NotificationList>(await user.get('/notifications').expect(200)).items.filter(
        (n) => !type || n.type === type,
      );
    const unread = async (user: TestUser): Promise<number> =>
      bodyOf<UnreadNotificationsCount>(await user.get('/notifications/unread-count').expect(200))
        .count;
    const inviteToBoard = async (owner: TestUser, boardId: string, to: TestUser, role = 'EDITOR') =>
      bodyOf<CreatedBoardInvitation>(
        await owner.post(`/boards/${boardId}/invitations`, { email: to.email, role }).expect(201),
      );

    it('board invitation → notification → accept by id marks it read', async () => {
      const { owner, guest, board } = await setup();
      const created = await inviteToBoard(owner, board.id, guest);
      await t.drainOutbox();

      const [item] = await listOf(guest, 'BOARD_INVITATION');
      expect(item).toMatchObject({
        read: false,
        actor: { id: owner.id, displayName: 'owner' },
        data: {
          boardId: board.id,
          boardName: 'Plan',
          invitationId: created.invitation.id,
          role: 'EDITOR',
        },
      });

      await guest.post(`/board-invitations/by-id/${created.invitation.id}/accept`).expect(200);
      await t.drainOutbox();
      expect((await listOf(guest, 'BOARD_INVITATION'))[0]?.read).toBe(true);
      expect(await unread(guest)).toBe(0);
    });

    it('workspace invitation accepted by id marks the notification read', async () => {
      const { owner, guest, workspace } = await setup();
      const created = bodyOf<CreatedWorkspaceInvitation>(
        await owner
          .post(`/workspaces/${workspace.id}/invitations`, { email: guest.email, role: 'MEMBER' })
          .expect(201),
      );
      await t.drainOutbox();
      const [item] = await listOf(guest, 'WORKSPACE_INVITATION');
      expect(item).toMatchObject({
        read: false,
        data: { workspaceName: 'Team', invitationId: created.invitation.id, role: 'MEMBER' },
      });

      await guest.post(`/invitations/by-id/${created.invitation.id}/accept`).expect(200);
      await t.drainOutbox();
      expect((await listOf(guest, 'WORKSPACE_INVITATION'))[0]?.read).toBe(true);
    });

    it('re-invite leaves one unread invitation', async () => {
      const { owner, guest, board } = await setup();
      await inviteToBoard(owner, board.id, guest, 'VIEWER');
      await t.drainOutbox();
      const second = await inviteToBoard(owner, board.id, guest, 'COMMENTER');
      await t.drainOutbox();

      const items = await listOf(guest, 'BOARD_INVITATION');
      expect(items).toHaveLength(2);
      expect(await unread(guest)).toBe(1);
      expect(items.filter((n) => !n.read).map((n) => n.data)).toEqual([
        expect.objectContaining({ invitationId: second.invitation.id, role: 'COMMENTER' }),
      ]);
    });

    it('redelivery does not duplicate', async () => {
      const { owner, guest, board } = await setup();
      await inviteToBoard(owner, board.id, guest);
      await t.drainOutbox();
      await t.sql(
        `UPDATE outbox_events SET status = 'PENDING', next_retry_at = now() WHERE event_type = 'boards.board-invitation-created' AND payload->>'boardId' = '${board.id}'`,
      );
      await t.drainOutbox();
      expect(await listOf(guest, 'BOARD_INVITATION')).toHaveLength(1);
      expect(await unread(guest)).toBe(1);
    });

    it('guest join via board invitation keeps workspace invitation unread', async () => {
      const { owner, guest, workspace, board } = await setup();
      bodyOf<CreatedWorkspaceInvitation>(
        await owner
          .post(`/workspaces/${workspace.id}/invitations`, { email: guest.email, role: 'MEMBER' })
          .expect(201),
      );
      const created = await inviteToBoard(owner, board.id, guest);
      await t.drainOutbox();
      await guest.post(`/board-invitations/by-id/${created.invitation.id}/accept`).expect(200);
      await t.drainOutbox();

      expect((await listOf(guest, 'BOARD_INVITATION'))[0]?.read).toBe(true);
      expect((await listOf(guest, 'WORKSPACE_INVITATION'))[0]?.read).toBe(false);
    });

    it('permission change notifies the target, not the actor', async () => {
      const { owner, guest, board } = await setup();
      const created = await inviteToBoard(owner, board.id, guest, 'VIEWER');
      await guest.post(`/board-invitations/by-id/${created.invitation.id}/accept`).expect(200);
      await t.drainOutbox();
      expect(await listOf(guest, 'BOARD_PERMISSION_CHANGED')).toHaveLength(0);

      await owner
        .patch(`/boards/${board.id}/permissions/${guest.id}`, { role: 'EDITOR' })
        .expect(200);
      await owner.delete(`/boards/${board.id}/permissions/${guest.id}`).expect(204);
      await t.drainOutbox();

      const items = await listOf(guest, 'BOARD_PERMISSION_CHANGED');
      expect(
        items.map((n) => (n.type === 'BOARD_PERMISSION_CHANGED' ? n.data.role : 'x')).sort(),
      ).toEqual(['EDITOR', null].sort());
      expect(items[0]?.actor?.id).toBe(owner.id);
      expect(await listOf(owner, 'BOARD_PERMISSION_CHANGED')).toHaveLength(0);
    });
  });

  describe('Notifications namespace (Socket.IO)', () => {
    let url: string;
    const sockets: Socket[] = [];

    beforeAll(async () => {
      await t.app.listen(0, '127.0.0.1');
      const { port } = (t.app.getHttpServer() as unknown as { address(): AddressInfo }).address();
      url = `http://127.0.0.1:${port}`;
    });

    afterEach(() => {
      for (const socket of sockets.splice(0)) socket.disconnect();
    });

    async function connect(namespace: string, user: TestUser | null): Promise<Socket> {
      const socket = io(url + namespace, {
        path: REALTIME_PATH,
        transports: ['websocket'],
        reconnection: false,
        // Managers are cached per URL; each test connects as a different user.
        forceNew: true,
        extraHeaders: user ? { cookie: `board_at=${user.accessToken}` } : {},
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('connect_error', reject);
      });
      return socket;
    }

    const nextEvent = <T>(socket: Socket, event: string): Promise<T> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No ${event} within 5s`)), 5_000);
        socket.once(event, (payload: T) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });

    async function ownerWithBoard() {
      const owner = await signUp(t.app, 'owner');
      const workspace = bodyOf<Workspace>(
        await owner.post('/workspaces', { name: 'Team' }).expect(201),
      );
      const board = bodyOf<Board>(
        await owner
          .post(`/workspaces/${workspace.id}/boards`, { name: 'Plan', visibility: 'WORKSPACE' })
          .expect(201),
      );
      await t.drainOutbox();
      return { owner, board };
    }

    it('pushes notification:created to the recipient namespace', async () => {
      const { owner, board } = await ownerWithBoard();
      const guest = await signUp(t.app, 'guest');
      const socket = await connect(NOTIFICATIONS_NAMESPACE, guest);
      const received = nextEvent<unknown>(socket, ServerEvent.notificationCreated);

      await owner
        .post(`/boards/${board.id}/invitations`, { email: guest.email, role: 'EDITOR' })
        .expect(201);
      await t.drainOutbox();

      const payload: NotificationCreated = NotificationCreatedSchema.parse(await received);
      expect(payload.unreadCount).toBe(1);
      expect(payload.notification).toMatchObject({ type: 'BOARD_INVITATION', read: false });
    });

    it('a board connection receives no notification events', async () => {
      const { owner, board } = await ownerWithBoard();
      const guest = await signUp(t.app, 'guest');
      const notifications = await connect(NOTIFICATIONS_NAMESPACE, guest);
      const boardSocket = await connect('/', guest);
      const onBoardNamespace = jest.fn();
      boardSocket.on(ServerEvent.notificationCreated, onBoardNamespace);
      boardSocket.on(ServerEvent.notificationsChanged, onBoardNamespace);

      const received = nextEvent<unknown>(notifications, ServerEvent.notificationCreated);
      const invitation = bodyOf<CreatedWorkspaceInvitation>(
        await owner
          .post(`/workspaces/${board.workspaceId}/invitations`, {
            email: guest.email,
            role: 'MEMBER',
          })
          .expect(201),
      );
      await guest.post(`/invitations/${invitation.token}/accept`).expect(200);
      await t.drainOutbox();
      const ack = (await boardSocket
        .timeout(5_000)
        .emitWithAck(ClientEvent.join, { boardId: board.id })) as RealtimeAck<unknown>;
      expect(ack).toMatchObject({ ok: true });
      await received;
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(onBoardNamespace).not.toHaveBeenCalled();
    });

    it('disconnects the notifications socket when its session is logged out', async () => {
      const { owner, board } = await ownerWithBoard();
      const guest = await signUp(t.app, 'guest');
      const socket = await connect(NOTIFICATIONS_NAMESPACE, guest);
      const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));
      const onCreated = jest.fn();
      socket.on(ServerEvent.notificationCreated, onCreated);

      await guest.post('/auth/logout').expect(204);
      expect(await disconnected).toBe('io server disconnect');

      await owner
        .post(`/boards/${board.id}/invitations`, { email: guest.email, role: 'EDITOR' })
        .expect(201);
      await t.drainOutbox();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(onCreated).not.toHaveBeenCalled();
    });

    it('rejects an unauthenticated connection with UNAUTHENTICATED', async () => {
      const error = await connect(NOTIFICATIONS_NAMESPACE, null).then(
        () => null,
        (e: Error & { data?: { code?: string } }) => e,
      );
      expect(error?.data?.code).toBe('UNAUTHENTICATED');
    });
  });
});
