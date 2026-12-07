import type {
  Board,
  BoardListResponse,
  CreatedWorkspaceInvitation,
  Workspace,
  WorkspaceInvitationListResponse,
  WorkspaceListResponse,
  WorkspaceMemberListResponse,
} from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Workspaces and boards (HTTP + PostgreSQL + Redis + outbox)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  async function createWorkspace(owner: TestUser, name = 'Design'): Promise<Workspace> {
    return bodyOf<Workspace>(await owner.post('/workspaces', { name }).expect(201));
  }

  async function invite(owner: TestUser, workspaceId: string, user: TestUser, role = 'MEMBER') {
    const res = await owner
      .post(`/workspaces/${workspaceId}/invitations`, { email: user.email, role })
      .expect(201);
    return bodyOf<CreatedWorkspaceInvitation>(res);
  }

  /** Owner + member + guest + outsider around one workspace. */
  async function team() {
    const [owner, member, guest, outsider] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'member'),
      signUp(t.app, 'guest'),
      signUp(t.app, 'outsider'),
    ]);
    const workspace = await createWorkspace(owner);
    for (const [user, role] of [
      [member, 'MEMBER'],
      [guest, 'GUEST'],
    ] as const) {
      const { token } = await invite(owner, workspace.id, user, role);
      await user.post(`/invitations/${token}/accept`).expect(200);
    }
    return { owner, member, guest, outsider, workspace };
  }

  async function createBoard(user: TestUser, workspaceId: string, body: object): Promise<Board> {
    return bodyOf<Board>(await user.post(`/workspaces/${workspaceId}/boards`, body).expect(201));
  }

  describe('workspaces', () => {
    it('creates a workspace owned by its creator and lists it', async () => {
      const owner = await signUp(t.app, 'creator');
      const workspace = await createWorkspace(owner, '  Product  ');
      expect(workspace).toMatchObject({ name: 'Product', role: 'OWNER', memberCount: 1 });
      const list = bodyOf<WorkspaceListResponse>(await owner.get('/workspaces').expect(200));
      expect(list.items.map((w) => w.id)).toEqual([workspace.id]);
    });

    it('hides workspaces from non-members', async () => {
      const { workspace, outsider } = await team();
      const res = await outsider.get(`/workspaces/${workspace.id}`).expect(404);
      expect(errorOf(res).reason).toBe('WORKSPACE_NOT_FOUND');
      await outsider.get('/workspaces/not-a-uuid').expect(404);
      const boards = await outsider.get(`/workspaces/${workspace.id}/boards`).expect(404);
      expect(errorOf(boards).reason).toBe('WORKSPACE_NOT_FOUND');
    });

    it('invites, accepts and lists members; the token is single-use and stored hashed', async () => {
      const { owner, member, guest, workspace } = await team();
      const members = bodyOf<WorkspaceMemberListResponse>(
        await owner.get(`/workspaces/${workspace.id}/members`).expect(200),
      );
      expect(members.items.map((m) => [m.displayName, m.role])).toEqual([
        ['owner', 'OWNER'],
        ['member', 'MEMBER'],
        ['guest', 'GUEST'],
      ]);
      const pending = bodyOf<WorkspaceInvitationListResponse>(
        await owner.get(`/workspaces/${workspace.id}/invitations`).expect(200),
      );
      expect(pending.items).toEqual([]);

      const newcomer = await signUp(t.app, 'newcomer');
      const { token } = await invite(owner, workspace.id, newcomer);
      const [hash] = await t.sql(
        `select token_hash from workspace_invitations where email = '${newcomer.email}'`,
      );
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(hash).not.toBe(token);

      // Someone else cannot use a forwarded link.
      const res = await member.post(`/invitations/${token}/accept`).expect(403);
      expect(errorOf(res).reason).toBe('INVITATION_EMAIL_MISMATCH');
      await newcomer.post(`/invitations/${token}/accept`).expect(200);
      await newcomer.post(`/invitations/${token}/accept`).expect(404);
      await guest.get(`/workspaces/${workspace.id}/members`).expect(403);
    });

    it('accepts a workspace invitation by id (addressee only)', async () => {
      const { owner, member, workspace } = await team();
      const newcomer = await signUp(t.app, 'newcomer');
      const created = await invite(owner, workspace.id, newcomer);

      const mismatch = await member
        .post(`/invitations/by-id/${created.invitation.id}/accept`)
        .expect(403);
      expect(errorOf(mismatch).reason).toBe('INVITATION_EMAIL_MISMATCH');

      const accepted = await newcomer
        .post(`/invitations/by-id/${created.invitation.id}/accept`)
        .expect(200);
      expect(bodyOf<{ workspaceId: string }>(accepted)).toEqual({ workspaceId: workspace.id });

      const again = await newcomer
        .post(`/invitations/by-id/${created.invitation.id}/accept`)
        .expect(404);
      expect(errorOf(again).reason).toBe('INVITATION_NOT_FOUND');
      const unknown = await newcomer
        .post('/invitations/by-id/00000000-0000-4000-8000-000000000000/accept')
        .expect(404);
      expect(errorOf(unknown).reason).toBe('INVITATION_NOT_FOUND');
      await newcomer.post('/invitations/by-id/not-a-uuid/accept').expect(404);
    });

    it('rejects inviting an existing member and lets only managers invite', async () => {
      const { owner, member, workspace } = await team();
      const dup = await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: member.email, role: 'GUEST' })
        .expect(409);
      expect(errorOf(dup).reason).toBe('ALREADY_WORKSPACE_MEMBER');
      await member
        .post(`/workspaces/${workspace.id}/invitations`, { email: 'x@example.com', role: 'GUEST' })
        .expect(403);
      await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: 'x@example.com', role: 'OWNER' })
        .expect(400);
    });

    it('enforces the owner rules: cannot leave, transfers ownership, then can leave', async () => {
      const { owner, member, workspace } = await team();
      const blocked = await owner
        .delete(`/workspaces/${workspace.id}/members/${owner.id}`)
        .expect(422);
      expect(errorOf(blocked).reason).toBe('OWNER_CANNOT_LEAVE');

      await owner.post(`/workspaces/${workspace.id}/ownership`, { userId: member.id }).expect(204);
      expect(
        bodyOf<Workspace>(await member.get(`/workspaces/${workspace.id}`).expect(200)).role,
      ).toBe('OWNER');
      await owner.delete(`/workspaces/${workspace.id}/members/${owner.id}`).expect(204);
      await owner.get(`/workspaces/${workspace.id}`).expect(404);
    });

    it('changes roles and removes members within the hierarchy', async () => {
      const { owner, member, guest, workspace } = await team();
      await member
        .patch(`/workspaces/${workspace.id}/members/${guest.id}`, { role: 'MEMBER' })
        .expect(403);
      await owner
        .patch(`/workspaces/${workspace.id}/members/${member.id}`, { role: 'ADMIN' })
        .expect(204);
      await member
        .patch(`/workspaces/${workspace.id}/members/${guest.id}`, { role: 'MEMBER' })
        .expect(204);
      await member.delete(`/workspaces/${workspace.id}/members/${guest.id}`).expect(204);
      await guest.get(`/workspaces/${workspace.id}`).expect(404);
    });
  });

  describe('boards and BoardAccessPolicy', () => {
    it('applies the permission matrix: owners manage, members view workspace boards, private boards stay private', async () => {
      const { owner, member, guest, outsider, workspace } = await team();
      const shared = await createBoard(owner, workspace.id, { name: 'Roadmap' });
      const secret = await createBoard(owner, workspace.id, {
        name: 'Secret',
        visibility: 'PRIVATE',
      });
      expect(shared).toMatchObject({
        role: 'OWNER',
        visibility: 'WORKSPACE',
        version: 1,
        status: 'ACTIVE',
      });

      const memberList = bodyOf<BoardListResponse>(
        await member.get(`/workspaces/${workspace.id}/boards`).expect(200),
      );
      expect(memberList.items.map((b) => b.name)).toEqual(['Roadmap']);
      expect(memberList.items[0]).toMatchObject({
        role: 'VIEWER',
        permissions: { canEdit: false, canComment: false, canManage: false, canDelete: false },
      });

      await member.get(`/boards/${secret.id}`).expect(404);
      await guest.get(`/boards/${shared.id}`).expect(404);
      await outsider.get(`/boards/${shared.id}`).expect(404);
      await outsider.get(`/workspaces/${workspace.id}/boards`).expect(404);
      await guest.post(`/workspaces/${workspace.id}/boards`, { name: 'x' }).expect(403);

      const denied = await member
        .patch(`/boards/${shared.id}`, { name: 'Hijack', expectedVersion: 1 })
        .expect(403);
      expect(errorOf(denied).reason).toBe('BOARD_PERMISSION_DENIED');
      await member.delete(`/boards/${shared.id}`).expect(403);
    });

    it('updates metadata with optimistic concurrency', async () => {
      const { owner, workspace } = await team();
      const board = await createBoard(owner, workspace.id, { name: 'Plan' });
      const updated = bodyOf<Board>(
        await owner
          .patch(`/boards/${board.id}`, {
            name: 'Plan v2',
            description: 'Notes',
            expectedVersion: 1,
          })
          .expect(200),
      );
      expect(updated).toMatchObject({ name: 'Plan v2', description: 'Notes', version: 2 });

      const stale = await owner
        .patch(`/boards/${board.id}`, { name: 'Stale', expectedVersion: 1 })
        .expect(409);
      expect(errorOf(stale)).toMatchObject({
        code: 'VERSION_CONFLICT',
        reason: 'BOARD_VERSION_CONFLICT',
      });
      await owner
        .patch(`/boards/${board.id}`, { visibility: 'NOBODY', expectedVersion: 2 })
        .expect(400);
    });

    it('archives (read-only), filters by status and restores', async () => {
      const { owner, workspace } = await team();
      const board = await createBoard(owner, workspace.id, { name: 'Old' });
      const archived = bodyOf<Board>(await owner.post(`/boards/${board.id}/archive`).expect(201));
      expect(archived).toMatchObject({
        status: 'ARCHIVED',
        permissions: { canEdit: false, canManage: true },
      });

      const readOnly = await owner
        .patch(`/boards/${board.id}`, { name: 'x', expectedVersion: archived.version })
        .expect(422);
      expect(errorOf(readOnly).reason).toBe('BOARD_ARCHIVED');

      const active = bodyOf<BoardListResponse>(
        await owner.get(`/workspaces/${workspace.id}/boards`).expect(200),
      );
      const inArchive = bodyOf<BoardListResponse>(
        await owner.get(`/workspaces/${workspace.id}/boards?status=ARCHIVED`).expect(200),
      );
      expect(active.items.map((b) => b.id)).not.toContain(board.id);
      expect(inArchive.items.map((b) => b.id)).toEqual([board.id]);

      expect(
        bodyOf<Board>(await owner.post(`/boards/${board.id}/restore`).expect(201)).status,
      ).toBe('ACTIVE');
    });

    it('supports favorites, recent boards and search across workspaces', async () => {
      const { owner, member, workspace } = await team();
      const alpha = await createBoard(owner, workspace.id, { name: 'Alpha launch' });
      await createBoard(owner, workspace.id, { name: 'Beta retro' });

      await member.post(`/boards/${alpha.id}/favorite`).expect(204);
      await member.post(`/boards/${alpha.id}/favorite`).expect(204);
      const favorites = bodyOf<BoardListResponse>(
        await member.get('/boards?scope=favorites').expect(200),
      );
      expect(favorites.items.map((b) => [b.name, b.isFavorite])).toEqual([['Alpha launch', true]]);
      // Favorites are per user.
      expect(
        bodyOf<BoardListResponse>(await owner.get('/boards?scope=favorites').expect(200)).items,
      ).toEqual([]);

      const search = bodyOf<BoardListResponse>(await member.get('/boards?query=RETRO').expect(200));
      expect(search.items.map((b) => b.name)).toEqual(['Beta retro']);
      const recent = bodyOf<BoardListResponse>(
        await member.get('/boards?scope=recent').expect(200),
      );
      expect(recent.items.map((b) => b.name)).toEqual(['Beta retro', 'Alpha launch']);

      await member.delete(`/boards/${alpha.id}/favorite`).expect(204);
      expect(
        bodyOf<BoardListResponse>(await member.get('/boards?scope=favorites').expect(200)).items,
      ).toEqual([]);
    });

    it('duplicates a viewable board into a new board owned by the caller', async () => {
      const { owner, member, workspace } = await team();
      const source = await createBoard(owner, workspace.id, {
        name: 'Template',
        description: 'Reusable',
      });
      const copy = bodyOf<Board>(await member.post(`/boards/${source.id}/duplicate`).expect(201));
      expect(copy).toMatchObject({
        name: 'Template (copy)',
        description: 'Reusable',
        ownerId: member.id,
        role: 'OWNER',
        version: 1,
      });
      expect(copy.id).not.toBe(source.id);
      // Board content is not copied yet (Phase 9, together with assets): the copy starts empty.
      const canvas = await member.get(`/boards/${copy.id}/canvas`).expect(200);
      expect(canvas.body).toMatchObject({ revision: '0', elements: [] });
    });

    it('creates mind map boards, lists their kind and keeps it on duplicate', async () => {
      const { owner, workspace } = await team();
      const map = await createBoard(owner, workspace.id, { name: 'Ideas', kind: 'MIND_MAP' });
      expect(map.kind).toBe('MIND_MAP');
      const plain = await createBoard(owner, workspace.id, { name: 'Plain' });
      expect(plain.kind).toBe('WHITEBOARD');
      const list = bodyOf<BoardListResponse>(
        await owner.get(`/workspaces/${workspace.id}/boards`).expect(200),
      );
      expect(Object.fromEntries(list.items.map((b) => [b.name, b.kind]))).toEqual({
        Ideas: 'MIND_MAP',
        Plain: 'WHITEBOARD',
      });
      const copy = bodyOf<Board>(await owner.post(`/boards/${map.id}/duplicate`).expect(201));
      expect(copy.kind).toBe('MIND_MAP');
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Bad', kind: 'SPREADSHEET' })
        .expect(400);
    });

    it('deletes boards (owner only); deleted boards are gone', async () => {
      const { owner, workspace } = await team();
      const board = await createBoard(owner, workspace.id, { name: 'Temp' });
      await owner.delete(`/boards/${board.id}`).expect(204);
      await owner.get(`/boards/${board.id}`).expect(404);
      await owner.delete(`/boards/${board.id}`).expect(404);
    });
  });

  describe('workspace deletion through the outbox', () => {
    it('revokes board access immediately and deletes the boards when the event is processed', async () => {
      const { owner, member, workspace } = await team();
      const board = await createBoard(owner, workspace.id, { name: 'Doomed' });

      await member.delete(`/workspaces/${workspace.id}`).expect(403);
      await owner.agent
        .delete(`/api/v1/workspaces/${workspace.id}`)
        .set('x-csrf-token', bodyOf<{ csrfToken: string }>(await owner.get('/auth/csrf')).csrfToken)
        .set('x-request-id', 'delete-ws-correlation')
        .expect(204);

      // Access is gone before the outbox runs: deleted workspaces have no members for the policy.
      await owner.get(`/boards/${board.id}`).expect(404);
      await member.get(`/workspaces/${workspace.id}/boards`).expect(404);
      expect(await t.sql(`select status from boards where id = '${board.id}'`)).toEqual(['ACTIVE']);

      const [pending] = await t.sql(
        `select status, metadata->>'correlationId' from outbox_events where event_type = 'workspaces.workspace-deleted' and aggregate_id = '${workspace.id}'`,
      );
      expect(pending).toBe('PENDING\tdelete-ws-correlation');

      expect(await t.drainOutbox()).toBeGreaterThan(0);
      expect(await t.sql(`select status from boards where id = '${board.id}'`)).toEqual([
        'DELETED',
      ]);
      expect(
        await t.sql(
          `select status from outbox_events where event_type = 'workspaces.workspace-deleted' and aggregate_id = '${workspace.id}'`,
        ),
      ).toEqual(['PROCESSED']);

      // Redelivery is harmless (idempotent consumer).
      await t.sql(
        `update outbox_events set status = 'PENDING' where aggregate_id = '${workspace.id}' and event_type = 'workspaces.workspace-deleted'`,
      );
      await t.drainOutbox();
      expect(await t.sql(`select status from boards where id = '${board.id}'`)).toEqual([
        'DELETED',
      ]);
    });

    it('records domain events for workspace and board changes', async () => {
      const { owner, workspace } = await team();
      await createBoard(owner, workspace.id, { name: 'Evented' });
      const types = await t.sql(
        `select distinct event_type from outbox_events where payload->>'workspaceId' = '${workspace.id}' order by 1`,
      );
      expect(types).toEqual(
        expect.arrayContaining([
          'boards.board-created',
          'workspaces.member-joined',
          'workspaces.workspace-created',
        ]),
      );
    });
  });
});
