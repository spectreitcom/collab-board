import type {
  Board,
  BoardAccessList,
  BoardInvitationList,
  CreatedBoardInvitation,
  CreatedShareLink,
  ShareLinkList,
  ShareLinkPreview,
  Workspace,
  WorkspaceListResponse,
} from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Board invitations and share links (spec 12, ADR-018)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  async function setup(visibility = 'PRIVATE') {
    const [owner, outsider, other] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'outsider'),
      signUp(t.app, 'other'),
    ]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Sharing' }).expect(201),
    );
    const board = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Plan', visibility })
        .expect(201),
    );
    return { owner, outsider, other, workspace, board };
  }

  const roleIn = async (user: TestUser, workspaceId: string) =>
    bodyOf<WorkspaceListResponse>(await user.get('/workspaces').expect(200)).items.find(
      (w) => w.id === workspaceId,
    )?.role;

  it('invites an outsider by e-mail: only the addressee accepts and becomes a guest with the role', async () => {
    const { owner, outsider, other, workspace, board } = await setup();
    const { invitation, token } = bodyOf<CreatedBoardInvitation>(
      await owner
        .post(`/boards/${board.id}/invitations`, { email: outsider.email, role: 'EDITOR' })
        .expect(201),
    );
    expect(invitation).toMatchObject({ email: outsider.email, role: 'EDITOR' });
    expect(
      bodyOf<BoardInvitationList>(await owner.get(`/boards/${board.id}/invitations`).expect(200))
        .items,
    ).toHaveLength(1);

    // Not managers: no listing, no inviting.
    await outsider.get(`/boards/${board.id}/invitations`).expect(404);

    const mismatch = await other.post(`/board-invitations/${token}/accept`).expect(403);
    expect(errorOf(mismatch).reason).toBe('BOARD_INVITATION_EMAIL_MISMATCH');
    await outsider.get(`/boards/${board.id}`).expect(404);

    const joined = await outsider.post(`/board-invitations/${token}/accept`).expect(200);
    expect(joined.body).toEqual({ boardId: board.id });
    expect(await roleIn(outsider, workspace.id)).toBe('GUEST');
    const seen = bodyOf<Board>(await outsider.get(`/boards/${board.id}`).expect(200));
    expect(seen).toMatchObject({ role: 'EDITOR', permissions: { canEdit: true } });

    // Used tokens reveal nothing; the pending list is empty.
    const reused = await outsider.post(`/board-invitations/${token}/accept`).expect(404);
    expect(errorOf(reused).reason).toBe('BOARD_INVITATION_NOT_FOUND');
    expect(
      bodyOf<BoardInvitationList>(await owner.get(`/boards/${board.id}/invitations`).expect(200))
        .items,
    ).toHaveLength(0);
    const access = bodyOf<BoardAccessList>(
      await owner.get(`/boards/${board.id}/permissions`).expect(200),
    );
    expect(access.items.map((e) => [e.userId, e.role])).toEqual([
      [owner.id, 'OWNER'],
      [outsider.id, 'EDITOR'],
    ]);
  });

  it('re-inviting revokes the earlier invitation; revoked invitations cannot be accepted; by-id accept works', async () => {
    const { owner, outsider, board } = await setup();
    const first = bodyOf<CreatedBoardInvitation>(
      await owner
        .post(`/boards/${board.id}/invitations`, { email: outsider.email, role: 'VIEWER' })
        .expect(201),
    );
    const second = bodyOf<CreatedBoardInvitation>(
      await owner
        .post(`/boards/${board.id}/invitations`, { email: outsider.email, role: 'COMMENTER' })
        .expect(201),
    );
    await outsider.post(`/board-invitations/${first.token}/accept`).expect(404);

    await owner.delete(`/boards/${board.id}/invitations/${second.invitation.id}`).expect(204);
    await outsider.post(`/board-invitations/${second.token}/accept`).expect(404);

    const third = bodyOf<CreatedBoardInvitation>(
      await owner
        .post(`/boards/${board.id}/invitations`, { email: outsider.email, role: 'COMMENTER' })
        .expect(201),
    );
    await outsider.post(`/board-invitations/by-id/${third.invitation.id}/accept`).expect(200);
    expect(bodyOf<Board>(await outsider.get(`/boards/${board.id}`).expect(200)).role).toBe(
      'COMMENTER',
    );

    // The owner cannot be invited; ownership cannot be granted.
    const self = await owner
      .post(`/boards/${board.id}/invitations`, { email: owner.email, role: 'EDITOR' })
      .expect(422);
    expect(errorOf(self).reason).toBe('OWNER_PERMISSION_IMMUTABLE');
    await owner
      .post(`/boards/${board.id}/invitations`, { email: outsider.email, role: 'OWNER' })
      .expect(400);
  });

  it('share links work only with link sharing on, never lower a role and stop working when revoked', async () => {
    const { owner, outsider, other, workspace, board } = await setup('WORKSPACE');
    const { link, token } = bodyOf<CreatedShareLink>(
      await owner
        .post(`/boards/${board.id}/share-links`, { role: 'COMMENTER', expiresInDays: 7 })
        .expect(201),
    );
    expect(link.expiresAt).not.toBeNull();

    // Visibility WORKSPACE: the link cannot be redeemed yet.
    const disabled = await outsider.post(`/share-links/${token}/join`).expect(422);
    expect(errorOf(disabled).reason).toBe('LINK_SHARING_DISABLED');

    await owner
      .patch(`/boards/${board.id}`, { visibility: 'SHARED_LINK', expectedVersion: board.version })
      .expect(200);
    const preview = bodyOf<ShareLinkPreview>(
      await outsider.get(`/share-links/${token}`).expect(200),
    );
    expect(preview).toMatchObject({
      boardId: board.id,
      boardName: 'Plan',
      role: 'COMMENTER',
      currentRole: null,
    });

    await outsider.post(`/share-links/${token}/join`).expect(200);
    expect(await roleIn(outsider, workspace.id)).toBe('GUEST');
    const seen = bodyOf<Board>(await outsider.get(`/boards/${board.id}`).expect(200));
    expect(seen).toMatchObject({ role: 'COMMENTER', permissions: { canComment: true } });
    expect(
      bodyOf<ShareLinkPreview>(await outsider.get(`/share-links/${token}`).expect(200)).currentRole,
    ).toBe('COMMENTER');

    // A stronger explicit role is kept when the link is used again.
    await owner
      .patch(`/boards/${board.id}/permissions/${outsider.id}`, { role: 'EDITOR' })
      .expect(200);
    await outsider.post(`/share-links/${token}/join`).expect(200);
    expect(bodyOf<Board>(await outsider.get(`/boards/${board.id}`).expect(200)).role).toBe(
      'EDITOR',
    );

    // The owner using the link stays the owner (links never grant ownership, nor touch it).
    await owner.post(`/share-links/${token}/join`).expect(200);
    expect(bodyOf<Board>(await owner.get(`/boards/${board.id}`).expect(200)).role).toBe('OWNER');

    expect(
      bodyOf<ShareLinkList>(await owner.get(`/boards/${board.id}/share-links`).expect(200)).items,
    ).toHaveLength(1);
    await outsider.get(`/boards/${board.id}/share-links`).expect(403);
    await owner.delete(`/boards/${board.id}/share-links/${link.id}`).expect(204);
    const revoked = await other.post(`/share-links/${token}/join`).expect(404);
    expect(errorOf(revoked).reason).toBe('SHARE_LINK_NOT_FOUND');
    await other.get(`/share-links/${token}`).expect(404);
    expect(
      bodyOf<ShareLinkList>(await owner.get(`/boards/${board.id}/share-links`).expect(200)).items,
    ).toHaveLength(0);
    // Joined users keep their explicit permission (ADR-018).
    await outsider.get(`/boards/${board.id}`).expect(200);
  });

  it('rejects invalid expiry, unknown tokens and share links of archived boards', async () => {
    const { owner, outsider, board } = await setup('SHARED_LINK');
    await owner
      .post(`/boards/${board.id}/share-links`, { role: 'VIEWER', expiresInDays: 0 })
      .expect(400);
    await outsider.get('/share-links/not-a-real-token').expect(404);
    const { token } = bodyOf<CreatedShareLink>(
      await owner.post(`/boards/${board.id}/share-links`, { role: 'VIEWER' }).expect(201),
    );
    await owner.post(`/boards/${board.id}/archive`).expect(201);
    const archived = await outsider.post(`/share-links/${token}/join`).expect(422);
    expect(errorOf(archived).reason).toBe('BOARD_ARCHIVED');
    await owner.post(`/boards/${board.id}/share-links`, { role: 'VIEWER' }).expect(422);
  });
});
