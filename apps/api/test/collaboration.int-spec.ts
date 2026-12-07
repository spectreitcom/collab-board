import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import {
  type AccessChanged,
  type AccessRevoked,
  type Board,
  type BoardJoined,
  type BoardOperationRequest,
  type BoardOperationResult,
  type CanvasChangesResponse,
  type CanvasElementDraft,
  ClientEvent,
  type CommentThread,
  type CommentThreadDeleted,
  type CommentThreadUpserted,
  type CreatedWorkspaceInvitation,
  type CursorUpdated,
  type ElementOperation,
  type OperationCommitted,
  type PresenceJoined,
  type PresenceLeft,
  type RealtimeAck,
  REALTIME_PATH,
  type SelectionUpdated,
  ServerEvent,
  type Workspace,
} from '@board/contracts';
import { io, type Socket } from 'socket.io-client';

import { bodyOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Real-time collaboration (Socket.IO + PostgreSQL + Redis)', () => {
  let t: TestApp;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startTestApp();
    await t.app.listen(0, '127.0.0.1');
    const { port } = (t.app.getHttpServer() as unknown as { address(): AddressInfo }).address();
    url = `http://127.0.0.1:${port}`;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await t?.stop();
  });

  function connect(user: TestUser | null, headers: Record<string, string> = {}): Socket {
    const socket = io(url, {
      path: REALTIME_PATH,
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        ...(user ? { cookie: `board_at=${user.accessToken}` } : {}),
        ...headers,
      },
    });
    sockets.push(socket);
    return socket;
  }

  async function connected(user: TestUser): Promise<Socket> {
    const socket = connect(user);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  async function request<T>(
    socket: Socket,
    event: string,
    payload: unknown,
  ): Promise<RealtimeAck<T>> {
    return (await socket.timeout(5_000).emitWithAck(event, payload)) as RealtimeAck<T>;
  }

  function next<T>(socket: Socket, event: string): Promise<T> {
    return new Promise((resolve) => socket.once(event, (payload: T) => resolve(payload)));
  }

  /** Resolves with what arrived within `ms` (to assert that nothing arrives). */
  function collect<T>(socket: Socket, event: string, ms = 300): Promise<T[]> {
    const received: T[] = [];
    const listener = (payload: T) => received.push(payload);
    socket.on(event, listener);
    return new Promise((resolve) =>
      setTimeout(() => {
        socket.off(event, listener);
        resolve(received);
      }, ms),
    );
  }

  async function setup() {
    const [owner, member, outsider] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'member'),
      signUp(t.app, 'outsider'),
    ]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Realtime' }).expect(201),
    );
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: member.email, role: 'MEMBER' })
        .expect(201),
    );
    await member.post(`/invitations/${token}/accept`).expect(200);
    const board = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Live', visibility: 'WORKSPACE' })
        .expect(201),
    );
    return { owner, member, outsider, workspace, board };
  }

  function note(x = 0): CanvasElementDraft {
    return {
      id: randomUUID(),
      type: 'STICKY_NOTE',
      x,
      y: 0,
      width: 200,
      height: 200,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        text: '',
        backgroundColor: '#fde68a',
        textColor: '#1f2937',
        fontFamily: 'SANS',
        fontSize: 20,
        textAlign: 'center',
        verticalAlign: 'middle',
      },
    };
  }

  const create = (element: CanvasElementDraft): ElementOperation => ({
    type: 'CREATE_ELEMENT',
    elementId: element.id,
    payload: { element },
  });

  const batch = (boardId: string, operations: ElementOperation[]): BoardOperationRequest => ({
    operationId: randomUUID(),
    boardId,
    clientId: 'ws-test',
    baseRevision: '0',
    operations,
  });

  it('authenticates the handshake and validates the Origin', async () => {
    const anonymous = connect(null);
    const error = await new Promise<Error & { data?: unknown }>((resolve) =>
      anonymous.once('connect_error', resolve),
    );
    expect(error.data).toEqual({ code: 'UNAUTHENTICATED' });

    const user = await signUp(t.app, 'origin');
    const foreign = connect(user, { origin: 'https://evil.example' });
    await expect(
      new Promise<void>((resolve, reject) => {
        foreign.once('connect', () => resolve());
        foreign.once('connect_error', reject);
      }),
    ).rejects.toBeDefined();
    await connected(user);
  });

  it('authorizes board rooms and shares presence', async () => {
    const { owner, member, outsider, board } = await setup();
    const denied = await request<BoardJoined>(await connected(outsider), ClientEvent.join, {
      boardId: board.id,
    });
    expect(denied).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    const a = await connected(owner);
    const joinedA = await request<BoardJoined>(a, ClientEvent.join, { boardId: board.id });
    expect(joinedA).toMatchObject({ ok: true, data: { revision: '0', canEdit: true } });

    const announced = next<PresenceJoined>(a, ServerEvent.presenceJoined);
    const b = await connected(member);
    const joinedB = await request<BoardJoined>(b, ClientEvent.join, { boardId: board.id });
    expect(joinedB.ok && joinedB.data.canEdit).toBe(false);
    expect(joinedB.ok && joinedB.data.presence.map((p) => p.userId).sort()).toEqual(
      [owner.id, member.id].sort(),
    );
    expect((await announced).presence).toMatchObject({ userId: member.id, displayName: 'member' });

    const left = next<PresenceLeft>(a, ServerEvent.presenceLeft);
    b.disconnect();
    expect(await left).toMatchObject({ boardId: board.id, userId: member.id });
  });

  it('rejects joining the room of a mind map board', async () => {
    const { owner, board } = await setup();
    const workspaceId = board.workspaceId;
    const mindMap = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspaceId}/boards`, { name: 'Map', kind: 'MIND_MAP' })
        .expect(201),
    );
    const joined = await request(await connected(owner), ClientEvent.join, { boardId: mindMap.id });
    expect(joined).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', reason: 'WRONG_BOARD_KIND' },
    });
  });

  it('commits operations over WebSocket and broadcasts every commit (REST too) after the transaction', async () => {
    const { owner, member, board } = await setup();
    const a = await connected(owner);
    const b = await connected(member);
    await request(a, ClientEvent.join, { boardId: board.id });
    await request(b, ClientEvent.join, { boardId: board.id });

    const element = note();
    const seenByA = next<OperationCommitted>(a, ServerEvent.committed);
    const seenByB = next<OperationCommitted>(b, ServerEvent.committed);
    const ack = await request<BoardOperationResult>(
      a,
      ClientEvent.submit,
      batch(board.id, [create(element)]),
    );
    expect(ack).toMatchObject({ ok: true, data: { revision: '1', duplicate: false } });
    for (const event of await Promise.all([seenByA, seenByB])) {
      expect(event).toMatchObject({
        boardId: board.id,
        operation: { revision: '1', actorId: owner.id, clientId: 'ws-test' },
      });
      expect(event.operation.elements[0]).toMatchObject({ id: element.id, version: 1 });
    }

    // REST commits reach the room as well (same command handler, spec 20).
    const restSeen = next<OperationCommitted>(b, ServerEvent.committed);
    await owner
      .post(`/boards/${board.id}/operations`, batch(board.id, [create(note(300))]))
      .expect(200);
    expect((await restSeen).operation.revision).toBe('2');

    // Viewers cannot edit; a stale version returns the authoritative state.
    const viewer = await request(b, ClientEvent.submit, batch(board.id, [create(note())]));
    expect(viewer).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    const move = (expectedVersion: number, x: number): ElementOperation => ({
      type: 'MOVE_ELEMENT',
      elementId: element.id,
      expectedVersion,
      payload: { x, y: 0 },
    });
    await request(a, ClientEvent.submit, batch(board.id, [move(1, 50)]));
    const conflict = await request(a, ClientEvent.submit, batch(board.id, [move(1, 90)]));
    expect(conflict).toMatchObject({
      ok: false,
      error: {
        code: 'VERSION_CONFLICT',
        conflicts: [{ elementId: element.id, element: { x: 50, version: 2 } }],
      },
    });

    // Duplicate submissions (lost acknowledgements) are committed and broadcast once.
    const duplicate = batch(board.id, [create(note(600))]);
    const broadcasts = collect<OperationCommitted>(b, ServerEvent.committed);
    const first = await request<BoardOperationResult>(a, ClientEvent.submit, duplicate);
    const second = await request<BoardOperationResult>(a, ClientEvent.submit, duplicate);
    expect(first.ok && second.ok && second.data.revision === first.data.revision).toBe(true);
    expect(second.ok && second.data.duplicate).toBe(true);
    expect(await broadcasts).toHaveLength(1);

    // Missed operations are recovered from the journal.
    const sync = await request<CanvasChangesResponse>(b, ClientEvent.sync, {
      boardId: board.id,
      afterRevision: '1',
    });
    expect(sync.ok && sync.data.operations.map((o) => o.revision)).toEqual(['2', '3', '4']);
  });

  it('relays cursors and selections to the other connections only', async () => {
    const { owner, member, board } = await setup();
    const a = await connected(owner);
    const b = await connected(member);
    await request(a, ClientEvent.join, { boardId: board.id });
    await request(b, ClientEvent.join, { boardId: board.id });

    const cursor = next<CursorUpdated>(b, ServerEvent.cursor);
    const ownEcho = collect<CursorUpdated>(a, ServerEvent.cursor);
    a.emit(ClientEvent.cursor, { boardId: board.id, x: 10.5, y: -20 });
    expect(await cursor).toMatchObject({ userId: owner.id, x: 10.5, y: -20 });
    expect(await ownEcho).toHaveLength(0);

    const selection = next<SelectionUpdated>(b, ServerEvent.selection);
    const id = randomUUID();
    await request(a, ClientEvent.selection, { boardId: board.id, elementIds: [id] });
    expect(await selection).toMatchObject({ userId: owner.id, elementIds: [id] });
    const rejoined = await request<BoardJoined>(b, ClientEvent.join, { boardId: board.id });
    expect(
      rejoined.ok && rejoined.data.presence.find((p) => p.userId === owner.id)?.selection,
    ).toEqual([id]);
  });

  it('removes connections from the room when they lose access during the session', async () => {
    const { owner, member, board } = await setup();
    const a = await connected(owner);
    const b = await connected(member);
    await request(a, ClientEvent.join, { boardId: board.id });
    await request(b, ClientEvent.join, { boardId: board.id });

    const revoked = next<AccessRevoked>(b, ServerEvent.accessRevoked);
    const changed = next<AccessChanged>(a, ServerEvent.accessChanged);
    await owner
      .patch(`/boards/${board.id}`, { visibility: 'PRIVATE', expectedVersion: board.version })
      .expect(200);
    await t.drainOutbox();
    expect(await revoked).toEqual({ boardId: board.id });
    expect(await changed).toEqual({ boardId: board.id, canEdit: true });

    // The revoked connection no longer receives the board's events.
    const afterRevocation = collect<OperationCommitted>(b, ServerEvent.committed);
    await request(a, ClientEvent.submit, batch(board.id, [create(note())]));
    expect(await afterRevocation).toHaveLength(0);
    const rejoin = await request(b, ClientEvent.join, { boardId: board.id });
    expect(rejoin).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });

    // Archiving keeps viewers but removes editing.
    const archived = next<AccessChanged>(a, ServerEvent.accessChanged);
    await owner.post(`/boards/${board.id}/archive`).expect(201);
    await t.drainOutbox();
    expect(await archived).toEqual({ boardId: board.id, canEdit: false });
  });

  it('applies explicit board permissions to open connections', async () => {
    const { owner, member, workspace } = await setup();
    const secret = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Secret', visibility: 'PRIVATE' })
        .expect(201),
    );
    await owner
      .post(`/boards/${secret.id}/permissions`, { userId: member.id, role: 'VIEWER' })
      .expect(201);
    const b = await connected(member);
    const joined = await request<BoardJoined>(b, ClientEvent.join, { boardId: secret.id });
    expect(joined).toMatchObject({ ok: true, data: { canEdit: false } });

    // Promoted to editor: told immediately and allowed to submit.
    const promoted = next<AccessChanged>(b, ServerEvent.accessChanged);
    await owner
      .patch(`/boards/${secret.id}/permissions/${member.id}`, { role: 'EDITOR' })
      .expect(200);
    await t.drainOutbox();
    expect(await promoted).toEqual({ boardId: secret.id, canEdit: true });
    const ack = await request(b, ClientEvent.submit, batch(secret.id, [create(note())]));
    expect(ack).toMatchObject({ ok: true });

    // Revoked on a private board: removed from the room.
    const revoked = next<AccessRevoked>(b, ServerEvent.accessRevoked);
    await owner.delete(`/boards/${secret.id}/permissions/${member.id}`).expect(204);
    await t.drainOutbox();
    expect(await revoked).toEqual({ boardId: secret.id });
    const refused = await request(b, ClientEvent.submit, batch(secret.id, [create(note())]));
    expect(refused).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('ends connections whose session was revoked', async () => {
    const { owner, board } = await setup();
    const a = await connected(owner);
    await request(a, ClientEvent.join, { boardId: board.id });
    const disconnected = next<string>(a, 'disconnect');
    await owner.post('/auth/logout').expect(204);
    const ack = await request(a, ClientEvent.submit, batch(board.id, [create(note())]));
    expect(ack).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(await disconnected).toBe('io server disconnect');
  });

  it('broadcasts comment thread changes to the board room', async () => {
    const { owner, member, board } = await setup();
    const b = await connected(member);
    await request(b, ClientEvent.join, { boardId: board.id });

    const created = next<CommentThreadUpserted>(b, ServerEvent.commentThreadUpserted);
    const thread = bodyOf<CommentThread>(
      await owner
        .post(`/boards/${board.id}/comment-threads`, { x: 1, y: 2, body: 'First' })
        .expect(201),
    );
    expect((await created).thread).toMatchObject({ id: thread.id, boardId: board.id });

    const replied = next<CommentThreadUpserted>(b, ServerEvent.commentThreadUpserted);
    const reply = bodyOf<CommentThread>(
      await owner.post(`/comment-threads/${thread.id}/comments`, { body: 'Reply' }).expect(201),
    );
    expect((await replied).thread.comments.map((c) => c.body)).toEqual(['First', 'Reply']);

    // The reply is removed first (placeholder, upsert); deleting the first comment then deletes the thread.
    const placeholder = next<CommentThreadUpserted>(b, ServerEvent.commentThreadUpserted);
    await owner.delete(`/comments/${reply.comments[1]?.id}`).expect(200);
    expect((await placeholder).thread.comments[1]).toMatchObject({ deleted: true });
    const deleted = next<CommentThreadDeleted>(b, ServerEvent.commentThreadDeleted);
    const commits = collect<OperationCommitted>(b, ServerEvent.committed);
    await owner.delete(`/comments/${reply.comments[0]?.id}`).expect(204);
    expect(await deleted).toEqual({ boardId: board.id, threadId: thread.id });
    // Comments never enter the canvas operation stream.
    expect(await commits).toHaveLength(0);
  });
});
