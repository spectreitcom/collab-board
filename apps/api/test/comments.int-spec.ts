import { randomUUID } from 'node:crypto';

import type {
  Board,
  BoardOperationRequest,
  CommentThread,
  CommentThreadList,
  CreatedWorkspaceInvitation,
  ElementOperation,
  MentionableUserList,
  Workspace,
} from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Comments (HTTP + PostgreSQL)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  async function join(owner: TestUser, workspaceId: string, user: TestUser, role = 'MEMBER') {
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspaceId}/invitations`, { email: user.email, role })
        .expect(201),
    );
    await user.post(`/invitations/${token}/accept`).expect(200);
  }

  /** Owner, a plain member (VIEWER), a COMMENTER, an EDITOR and an outsider, on a workspace-visible whiteboard. */
  async function setup() {
    const [owner, viewer, commenter, editor, outsider] = await Promise.all(
      ['owner', 'viewer', 'commenter', 'editor', 'outsider'].map((n) => signUp(t.app, n)),
    );
    if (!owner || !viewer || !commenter || !editor || !outsider) throw new Error('signup');
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Comments' }).expect(201),
    );
    for (const user of [viewer, commenter, editor]) await join(owner, workspace.id, user);
    const create = async (kind: 'WHITEBOARD' | 'MIND_MAP') =>
      bodyOf<Board>(
        await owner
          .post(`/workspaces/${workspace.id}/boards`, { name: kind, kind, visibility: 'WORKSPACE' })
          .expect(201),
      );
    const board = await create('WHITEBOARD');
    const mindMap = await create('MIND_MAP');
    await owner
      .post(`/boards/${board.id}/permissions`, { userId: commenter.id, role: 'COMMENTER' })
      .expect(201);
    await owner
      .post(`/boards/${board.id}/permissions`, { userId: editor.id, role: 'EDITOR' })
      .expect(201);
    return { owner, viewer, commenter, editor, outsider, workspace, board, mindMap };
  }

  const start = (user: TestUser, boardId: string, body = 'Hello', extra: object = {}) =>
    user.post(`/boards/${boardId}/comment-threads`, { x: 10, y: 20, body, ...extra });

  it('lets a VIEWER read threads but not write', async () => {
    const { owner, viewer, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id).expect(201));
    const list = bodyOf<CommentThreadList>(
      await viewer.get(`/boards/${board.id}/comment-threads`).expect(200),
    );
    expect(list.items.map((i) => i.id)).toEqual([thread.id]);
    await viewer.get(`/comment-threads/${thread.id}`).expect(200);
    const denied = await start(viewer, board.id).expect(403);
    expect(errorOf(denied).reason).toBe('FORBIDDEN');
    await viewer.post(`/comment-threads/${thread.id}/comments`, { body: 'x' }).expect(403);
    await viewer.post(`/comment-threads/${thread.id}/resolve`).expect(403);
    await viewer.get(`/boards/${board.id}/mentionable-users`).expect(403);
  });

  it('lets a COMMENTER create, reply, resolve and reopen', async () => {
    const { commenter, owner, board } = await setup();
    const thread = bodyOf<CommentThread>(
      await start(commenter, board.id, 'First', { elementId: randomUUID() }).expect(201),
    );
    expect(thread).toMatchObject({
      status: 'OPEN',
      version: 1,
      createdBy: { id: commenter.id, displayName: 'commenter' },
    });
    expect(thread.comments).toHaveLength(1);
    const replied = bodyOf<CommentThread>(
      await owner.post(`/comment-threads/${thread.id}/comments`, { body: ' Reply ' }).expect(201),
    );
    expect(replied.comments.map((c) => c.body)).toEqual(['First', 'Reply']);
    const resolved = bodyOf<CommentThread>(
      await commenter.post(`/comment-threads/${thread.id}/resolve`).expect(200),
    );
    expect(resolved).toMatchObject({ status: 'RESOLVED', resolvedBy: { id: commenter.id } });
    const open = bodyOf<CommentThreadList>(
      await owner.get(`/boards/${board.id}/comment-threads?status=OPEN`).expect(200),
    );
    expect(open.items).toHaveLength(0);
    const reopened = bodyOf<CommentThread>(
      await commenter.post(`/comment-threads/${thread.id}/reopen`).expect(200),
    );
    expect(reopened).toMatchObject({ status: 'OPEN', resolvedAt: null, resolvedBy: null });
  });

  it('strips mentions of users who cannot view the board and stores the rest', async () => {
    const { owner, commenter, outsider, board } = await setup();
    const body = `cc <@${commenter.id}> and <@${outsider.id}>`;
    const thread = bodyOf<CommentThread>(await start(owner, board.id, body).expect(201));
    expect(thread.comments[0]?.body).toBe(`cc <@${commenter.id}> and`);
    expect(thread.comments[0]?.mentions).toEqual([{ id: commenter.id, displayName: 'commenter' }]);
    expect(
      await t.sql(`SELECT count(*) FROM comment_mentions WHERE user_id = '${outsider.id}'`),
    ).toEqual(['0']);
    expect(
      await t.sql(`SELECT count(*) FROM comment_mentions WHERE user_id = '${commenter.id}'`),
    ).toEqual(['1']);
  });

  it('lets an EDITOR edit only their own comment', async () => {
    const { owner, editor, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id, 'Owner says').expect(201));
    const reply = bodyOf<CommentThread>(
      await editor.post(`/comment-threads/${thread.id}/comments`, { body: 'Mine' }).expect(201),
    );
    const mine = reply.comments[1]?.id;
    const theirs = reply.comments[0]?.id;
    const edited = bodyOf<CommentThread>(
      await editor.patch(`/comments/${mine}`, { body: 'Mine, edited' }).expect(200),
    );
    expect(edited.comments[1]).toMatchObject({ body: 'Mine, edited', deleted: false });
    expect(edited.comments[1]?.editedAt).not.toBeNull();
    await editor.patch(`/comments/${theirs}`, { body: 'Hijack' }).expect(403);
    await owner.patch(`/comments/${mine}`, { body: 'Hijack' }).expect(403);
  });

  it("lets the board owner delete someone else's comment; the thread keeps a placeholder", async () => {
    const { owner, editor, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id, 'Owner says').expect(201));
    const reply = bodyOf<CommentThread>(
      await editor
        .post(`/comment-threads/${thread.id}/comments`, { body: 'Editor says' })
        .expect(201),
    );
    await editor.delete(`/comments/${reply.comments[0]?.id}`).expect(403);
    const after = bodyOf<CommentThread>(
      await owner.delete(`/comments/${reply.comments[1]?.id}`).expect(200),
    );
    expect(after.comments[1]).toMatchObject({ deleted: true, body: '', mentions: [] });
  });

  it('deleting the last live comment deletes the thread (204)', async () => {
    const { owner, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id, 'Only one').expect(201));
    await owner.delete(`/comments/${thread.comments[0]?.id}`).expect(204);
    await owner.get(`/comment-threads/${thread.id}`).expect(404);
    expect(await t.sql(`SELECT count(*) FROM comments WHERE thread_id = '${thread.id}'`)).toEqual([
      '0',
    ]);
  });

  it('keeps both replies when two arrive at once', async () => {
    const { owner, commenter, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id, 'Start').expect(201));
    const [a, b] = await Promise.all([
      owner.post(`/comment-threads/${thread.id}/comments`, { body: 'A' }),
      commenter.post(`/comment-threads/${thread.id}/comments`, { body: 'B' }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const read = bodyOf<CommentThread>(
      await owner.get(`/comment-threads/${thread.id}`).expect(200),
    );
    expect(read.comments.map((c) => c.body).sort()).toEqual(['A', 'B', 'Start']);
  });

  it('rejects every write on an archived board with BOARD_READ_ONLY', async () => {
    const { owner, commenter, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(commenter, board.id, 'Before').expect(201));
    const commentId = thread.comments[0]?.id;
    await owner.post(`/boards/${board.id}/archive`).expect(201);
    for (const user of [commenter, owner]) {
      const writes = [
        start(user, board.id),
        user.post(`/comment-threads/${thread.id}/comments`, { body: 'x' }),
        user.post(`/comment-threads/${thread.id}/resolve`),
        user.post(`/comment-threads/${thread.id}/reopen`),
        user.patch(`/comments/${commentId}`, { body: 'x' }),
        user.delete(`/comments/${commentId}`),
      ];
      for (const res of await Promise.all(writes)) {
        expect(res.status).toBe(403);
        expect(errorOf(res).reason).toBe('BOARD_READ_ONLY');
      }
    }
    await owner.get(`/boards/${board.id}/comment-threads`).expect(200);
  });

  it('refuses comments on a mind map', async () => {
    const { owner, mindMap } = await setup();
    const res = await start(owner, mindMap.id).expect(422);
    expect(errorOf(res).reason).toBe('COMMENTS_NOT_SUPPORTED');
    await owner.get(`/boards/${mindMap.id}/comment-threads`).expect(422);
  });

  it('answers 404 for deleted boards, outsiders and malformed ids', async () => {
    const { owner, outsider, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id).expect(201));
    expect(
      errorOf(await outsider.get(`/boards/${board.id}/comment-threads`).expect(404)).reason,
    ).toBe('BOARD_NOT_FOUND');
    await outsider.get(`/comment-threads/${thread.id}`).expect(404);
    await outsider.post(`/comment-threads/${thread.id}/seen`).expect(404);
    await owner.get('/boards/not-an-id/comment-threads').expect(404);
    await owner.get('/comment-threads/not-an-id').expect(404);
    await owner.post('/comment-threads/not-an-id/comments', { body: 'x' }).expect(404);
    await owner.post('/comment-threads/not-an-id/resolve').expect(404);
    await owner.patch('/comments/not-an-id', { body: 'x' }).expect(404);
    await owner.delete('/comments/not-an-id').expect(404);
    await owner.delete(`/boards/${board.id}`).expect(204);
    await owner.get(`/boards/${board.id}/comment-threads`).expect(404);
    await start(owner, board.id).expect(404);
    await owner.get(`/comment-threads/${thread.id}`).expect(404);
  });

  it('answers COMMENT_NOT_FOUND to outsiders on PATCH and DELETE, like for an unknown id', async () => {
    const { owner, outsider, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id).expect(201));
    const id = thread.comments[0]?.id;
    const patch = await outsider.patch(`/comments/${id}`, { body: 'x' }).expect(404);
    expect(errorOf(patch).reason).toBe('COMMENT_NOT_FOUND');
    const del = await outsider.delete(`/comments/${id}`).expect(404);
    expect(errorOf(del).reason).toBe('COMMENT_NOT_FOUND');
    const unknown = await outsider.delete(`/comments/${randomUUID()}`).expect(404);
    expect(errorOf(unknown).reason).toBe('COMMENT_NOT_FOUND');
  });

  it('deletes the mention rows of mentions removed or stripped by an edit', async () => {
    const { owner, commenter, outsider, board } = await setup();
    const thread = bodyOf<CommentThread>(
      await start(owner, board.id, `hi <@${commenter.id}>`).expect(201),
    );
    const id = thread.comments[0]?.id;
    const count = () => t.sql(`SELECT count(*) FROM comment_mentions WHERE comment_id = '${id}'`);
    expect(await count()).toEqual(['1']);
    await owner.patch(`/comments/${id}`, { body: `bye <@${outsider.id}>` }).expect(200);
    expect(await count()).toEqual(['0']);
  });

  it('validates bodies', async () => {
    const { owner, board } = await setup();
    await start(owner, board.id, '').expect(400);
    await start(owner, board.id, 'x'.repeat(5001)).expect(400);
    const blank = await start(owner, board.id, '   ').expect(422);
    expect(errorOf(blank).reason).toBe('INVALID_COMMENT_BODY');
  });

  it('marks the notifications of a thread read when it is seen', async () => {
    const { owner, commenter, board } = await setup();
    const thread = bodyOf<CommentThread>(await start(owner, board.id).expect(201));
    const seed = async (read: boolean) => {
      const id = randomUUID();
      await t.sql(
        `INSERT INTO notifications (id, user_id, type, actor_id, actor_name, data, subject_id, source_event_id, created_at, read_at)
         VALUES ('${id}', '${commenter.id}', 'USER_MENTION', '${owner.id}', 'owner', '{}', '${thread.id}',
           '${randomUUID()}', now(), ${read ? 'now()' : 'NULL'})`,
      );
    };
    await seed(false);
    await seed(false);
    await commenter.post(`/comment-threads/${thread.id}/seen`).expect(204);
    expect(
      await t.sql(
        `SELECT count(*) FROM notifications WHERE subject_id = '${thread.id}' AND read_at IS NULL`,
      ),
    ).toEqual(['0']);
    await commenter.post(`/comment-threads/${thread.id}/seen`).expect(204);
  });

  it('filters mentionable users by name or e-mail and caps the list', async () => {
    const { owner, commenter, board } = await setup();
    const all = bodyOf<MentionableUserList>(
      await commenter.get(`/boards/${board.id}/mentionable-users`).expect(200),
    );
    expect(all.items.map((u) => u.displayName)).toEqual(['commenter', 'editor', 'owner', 'viewer']);
    const some = bodyOf<MentionableUserList>(
      await commenter.get(`/boards/${board.id}/mentionable-users?q=EDI`).expect(200),
    );
    expect(some.items.map((u) => u.displayName)).toEqual(['editor']);
    expect(some.items[0]?.email).toContain('@example.com');
    const byEmail = bodyOf<MentionableUserList>(
      await owner
        .get(`/boards/${board.id}/mentionable-users?q=${encodeURIComponent(commenter.email)}`)
        .expect(200),
    );
    expect(byEmail.items.map((u) => u.id)).toEqual([commenter.id]);
  });

  it('mention and reply notify the right people', async () => {
    const { owner: a, commenter: b, editor: c, board } = await setup();
    const notes = async (userId: string) =>
      await t.sql(
        `SELECT type || '|' || (data->>'excerpt') FROM notifications WHERE user_id = '${userId}' ORDER BY 1`,
      );
    const thread = bodyOf<CommentThread>(await start(a, board.id, `ping <@${b.id}>`).expect(201));
    await t.drainOutbox();
    expect(await notes(b.id)).toEqual(['USER_MENTION|ping @commenter']);
    expect(await notes(a.id)).toEqual([]);
    // B replies: only the creator is a participant besides B.
    await b.post(`/comment-threads/${thread.id}/comments`, { body: 'on it' }).expect(201);
    await t.drainOutbox();
    expect(await notes(a.id)).toEqual(['COMMENT_REPLY|on it']);
    // C replies: A and B (now a commenter) are notified, C is not.
    await c.post(`/comment-threads/${thread.id}/comments`, { body: 'me too' }).expect(201);
    await t.drainOutbox();
    expect(await notes(a.id)).toEqual(['COMMENT_REPLY|me too', 'COMMENT_REPLY|on it']);
    expect(await notes(b.id)).toEqual(['COMMENT_REPLY|me too', 'USER_MENTION|ping @commenter']);
    expect(await notes(c.id)).toEqual([]);
    // Deleting the last live comment deletes the thread and every notification about it.
    const { comments } = bodyOf<CommentThread>(
      await a.get(`/comment-threads/${thread.id}`).expect(200),
    );
    for (const [index, comment] of comments.entries()) {
      await a.delete(`/comments/${comment.id}`).expect(index === comments.length - 1 ? 204 : 200);
    }
    await t.drainOutbox();
    expect(
      await t.sql(`SELECT count(*) FROM notifications WHERE subject_id = '${thread.id}'`),
    ).toEqual(['0']);
  });

  it('deleting an attached element detaches the thread; restoring re-attaches it', async () => {
    const { owner, board } = await setup();
    const elementId = randomUUID();
    const submit = (operations: ElementOperation[]) =>
      owner
        .post(`/boards/${board.id}/operations`, {
          operationId: randomUUID(),
          boardId: board.id,
          clientId: 'tab-1',
          baseRevision: '0',
          operations,
        } satisfies BoardOperationRequest)
        .expect(200);
    await submit([
      {
        type: 'CREATE_ELEMENT',
        elementId,
        payload: {
          element: {
            id: elementId,
            type: 'STICKY_NOTE',
            x: 100,
            y: 50,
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
          },
        },
      },
    ]);
    const thread = bodyOf<CommentThread>(
      await start(owner, board.id, 'Pinned', { elementId }).expect(201),
    );
    expect(thread).toMatchObject({ x: 10, y: 20, detachedX: null, detachedY: null });
    /** The comments module reacts to the in-process canvas event after the commit, so poll briefly. */
    const settled = async (done: (t: CommentThread) => boolean): Promise<CommentThread> => {
      for (let attempt = 0; ; attempt++) {
        const current = bodyOf<CommentThread>(
          await owner.get(`/comment-threads/${thread.id}`).expect(200),
        );
        if (done(current) || attempt >= 50) return current;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };

    await submit([{ type: 'DELETE_ELEMENT', elementId, expectedVersion: 1, payload: {} }]);
    const detached = await settled((t) => t.detachedX !== null);
    expect(detached).toMatchObject({ elementId, x: 10, y: 20, detachedX: 110, detachedY: 70 });

    await submit([{ type: 'RESTORE_ELEMENT', elementId, expectedVersion: 2, payload: {} }]);
    const reattached = await settled((t) => t.detachedX === null);
    expect(reattached).toMatchObject({ elementId, detachedX: null, detachedY: null });
    // Comment traffic never enters the canvas operation log.
    expect(
      await t.sql(`SELECT count(*) FROM board_operations WHERE board_id = '${board.id}'`),
    ).toEqual(['3']);
  });
});
