import { randomUUID } from 'node:crypto';

import type {
  Board,
  BoardAccessList,
  BoardListResponse,
  CreatedWorkspaceInvitation,
  Workspace,
} from '@board/contracts';

import { BOARD_DIRECTORY, type BoardDirectory } from '../src/shared/application';
import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Board permissions (spec 12)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  async function join(owner: TestUser, workspaceId: string, user: TestUser, role: string) {
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspaceId}/invitations`, { email: user.email, role })
        .expect(201),
    );
    await user.post(`/invitations/${token}/accept`).expect(200);
  }

  async function setup() {
    const [owner, member, guest, outsider] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'member'),
      signUp(t.app, 'guest'),
      signUp(t.app, 'outsider'),
    ]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Perm' }).expect(201),
    );
    await join(owner, workspace.id, member, 'MEMBER');
    await join(owner, workspace.id, guest, 'GUEST');
    const board = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Shared', visibility: 'WORKSPACE' })
        .expect(201),
    );
    const privateBoard = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Secret', visibility: 'PRIVATE' })
        .expect(201),
    );
    return { owner, member, guest, outsider, workspace, board, privateBoard };
  }

  const createNote = (boardId: string) => {
    const id = randomUUID();
    return {
      operationId: randomUUID(),
      boardId,
      clientId: 'perm-test',
      baseRevision: '0',
      operations: [
        {
          type: 'CREATE_ELEMENT',
          elementId: id,
          payload: {
            element: {
              id,
              type: 'TEXT',
              x: 0,
              y: 0,
              width: 100,
              height: 40,
              rotation: 0,
              orderKey: 'a0',
              opacity: 1,
              locked: false,
              visible: true,
              parentId: null,
              properties: {
                text: 'Hi',
                color: '#111827',
                fontFamily: 'SANS',
                fontSize: 16,
                textAlign: 'left',
              },
            },
          },
        },
      ],
    };
  };

  it('grants editing to a workspace member, who can then change the canvas', async () => {
    const { owner, member, board } = await setup();
    expect(bodyOf<Board>(await member.get(`/boards/${board.id}`).expect(200)).role).toBe('VIEWER');
    await member.post(`/boards/${board.id}/operations`, createNote(board.id)).expect(403);

    const list = bodyOf<BoardAccessList>(
      await owner
        .post(`/boards/${board.id}/permissions`, { userId: member.id, role: 'EDITOR' })
        .expect(201),
    );
    expect(list.items.map((e) => [e.displayName, e.role, e.source])).toEqual([
      ['owner', 'OWNER', 'OWNER'],
      ['member', 'EDITOR', 'EXPLICIT'],
    ]);

    const asMember = bodyOf<Board>(await member.get(`/boards/${board.id}`).expect(200));
    expect(asMember).toMatchObject({
      role: 'EDITOR',
      permissions: { canEdit: true, canManage: false },
    });
    await member.post(`/boards/${board.id}/operations`, createNote(board.id)).expect(200);
    // Editors do not manage sharing.
    const denied = await member
      .post(`/boards/${board.id}/permissions`, { userId: member.id, role: 'VIEWER' })
      .expect(403);
    expect(errorOf(denied).reason).toBe('BOARD_PERMISSION_DENIED');
  });

  it('opens private boards and gives guests access only through explicit permissions', async () => {
    const { owner, member, guest, workspace, privateBoard, board } = await setup();
    await member.get(`/boards/${privateBoard.id}`).expect(404);
    await guest.get(`/boards/${board.id}`).expect(404);

    await owner
      .post(`/boards/${privateBoard.id}/permissions`, { userId: member.id, role: 'COMMENTER' })
      .expect(201);
    await owner
      .post(`/boards/${board.id}/permissions`, { userId: guest.id, role: 'VIEWER' })
      .expect(201);

    expect(bodyOf<Board>(await member.get(`/boards/${privateBoard.id}`).expect(200)).role).toBe(
      'COMMENTER',
    );
    const memberBoards = bodyOf<BoardListResponse>(
      await member.get(`/workspaces/${workspace.id}/boards`).expect(200),
    );
    expect(memberBoards.items.map((b) => b.name).sort()).toEqual(['Secret', 'Shared']);
    const guestBoards = bodyOf<BoardListResponse>(
      await guest.get(`/workspaces/${workspace.id}/boards`).expect(200),
    );
    expect(guestBoards.items.map((b) => [b.name, b.role])).toEqual([['Shared', 'VIEWER']]);
  });

  it('validates targets and roles, changes and revokes permissions', async () => {
    const { owner, member, outsider, board } = await setup();
    const grant = (body: object) => owner.post(`/boards/${board.id}/permissions`, body);

    expect(errorOf(await grant({ userId: outsider.id, role: 'EDITOR' }).expect(422)).reason).toBe(
      'TARGET_NOT_WORKSPACE_MEMBER',
    );
    expect(errorOf(await grant({ userId: owner.id, role: 'EDITOR' }).expect(422)).reason).toBe(
      'OWNER_PERMISSION_IMMUTABLE',
    );
    await grant({ userId: member.id, role: 'OWNER' }).expect(400);
    await owner
      .patch(`/boards/${board.id}/permissions/${member.id}`, { role: 'EDITOR' })
      .expect(404);

    await grant({ userId: member.id, role: 'VIEWER' }).expect(201);
    const changed = bodyOf<BoardAccessList>(
      await owner
        .patch(`/boards/${board.id}/permissions/${member.id}`, { role: 'EDITOR' })
        .expect(200),
    );
    expect(changed.items.find((e) => e.userId === member.id)?.role).toBe('EDITOR');
    // Viewers can see who has access.
    await member.get(`/boards/${board.id}/permissions`).expect(200);

    await owner.delete(`/boards/${board.id}/permissions/${member.id}`).expect(204);
    await owner.delete(`/boards/${board.id}/permissions/${member.id}`).expect(404);
    // Revoked: subsequent operations are refused; workspace default access remains.
    expect(bodyOf<Board>(await member.get(`/boards/${board.id}`).expect(200)).role).toBe('VIEWER');
    await member.post(`/boards/${board.id}/operations`, createNote(board.id)).expect(403);
    expect(
      await t.sql(
        `select count(*) from outbox_events where event_type like 'boards.board-permission-%' and aggregate_id = '${board.id}'`,
      ),
    ).toEqual(['3']);
  });
  it('viewers lists owner, explicit roles and workspace members by visibility', async () => {
    const { owner, member, guest, outsider, board, privateBoard } = await setup();
    const directory = t.app.get<BoardDirectory>(BOARD_DIRECTORY, { strict: false });
    const sorted = (ids: string[]) => [...ids].sort();

    // WORKSPACE visibility: owner and plain members; guests and non-members are excluded.
    expect(sorted(await directory.viewers(board.id))).toEqual(sorted([owner.id, member.id]));
    // PRIVATE: only the owner.
    expect(await directory.viewers(privateBoard.id)).toEqual([owner.id]);

    // An explicit role adds a guest, also on a private board; never a non-member.
    await owner
      .post(`/boards/${board.id}/permissions`, { userId: guest.id, role: 'VIEWER' })
      .expect(201);
    await owner
      .post(`/boards/${privateBoard.id}/permissions`, { userId: member.id, role: 'COMMENTER' })
      .expect(201);
    expect(sorted(await directory.viewers(board.id))).toEqual(
      sorted([owner.id, member.id, guest.id]),
    );
    expect(sorted(await directory.viewers(privateBoard.id))).toEqual(sorted([owner.id, member.id]));
    expect(await directory.viewers(randomUUID())).toEqual([]);
    expect(await directory.viewers('not-an-id')).toEqual([]);
    void outsider;
  });

  it('access reports canManage and archived', async () => {
    const { owner, member, board } = await setup();
    const directory = t.app.get<BoardDirectory>(BOARD_DIRECTORY, { strict: false });

    expect(await directory.access(board.id, owner.id)).toMatchObject({
      canManage: true,
      archived: false,
      canComment: true,
    });
    expect(await directory.access(board.id, member.id)).toMatchObject({
      canManage: false,
      archived: false,
    });
    await owner.post(`/boards/${board.id}/archive`).expect(201);
    expect(await directory.access(board.id, owner.id)).toMatchObject({
      canView: true,
      canComment: false,
      canManage: true,
      archived: true,
    });
    expect(await directory.access(board.id, member.id)).toMatchObject({
      canView: true,
      canEdit: false,
      archived: true,
    });
  });
});
