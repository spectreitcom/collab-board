import { UserId } from '../../../shared/domain';
import {
  Board,
  BoardAccessPolicy,
  BoardArchived,
  BoardArchivedException,
  BoardDescription,
  BoardDuplicated,
  BoardId,
  BoardName,
  BoardNotFoundException,
  BoardPermissionChanged,
  BoardPermissionGranted,
  BoardPermissionNotFoundException,
  BoardPermissionRevoked,
  BoardRenamed,
  InvalidBoardRoleException,
  OwnerPermissionImmutableException,
  BoardVersionConflictException,
  LinkSharingDisabledException,
  type BoardKind,
  type BoardStatus,
  type BoardVisibility,
} from './index';

const now = new Date('2026-12-01T10:00:00Z');
const owner = UserId.generate();
const other = UserId.generate();

function board(visibility: BoardVisibility = 'WORKSPACE', kind: BoardKind = 'WHITEBOARD') {
  const b = Board.create({
    id: BoardId.generate(),
    workspaceId: 'ws',
    ownerId: owner,
    name: BoardName.create('Roadmap'),
    visibility,
    kind,
    now,
  });
  b.pullDomainEvents();
  return b;
}

describe('Board', () => {
  it('rejects multi-line names', () => {
    expect(() => BoardName.create('a\nb')).toThrow();
  });

  it('enables share links only with SHARED_LINK visibility', () => {
    expect(() => board('WORKSPACE').assertLinkSharingEnabled()).toThrow(
      LinkSharingDisabledException,
    );
    expect(() => board('SHARED_LINK').assertLinkSharingEnabled()).not.toThrow();
    expect(
      BoardAccessPolicy.workspaceRole(
        { ownerId: owner, visibility: 'SHARED_LINK', status: 'ACTIVE' },
        'MEMBER',
      ),
    ).toBe('VIEWER');
  });

  it('grantAtLeast never lowers a role and ignores the owner', () => {
    const b = board();
    expect(b.grantAtLeast(other, 'COMMENTER', owner, now, 'SHARE_LINK')).toBe(true);
    expect(b.grantAtLeast(other, 'VIEWER', owner, now, 'SHARE_LINK')).toBe(false);
    expect(b.explicitRole(other)).toBe('COMMENTER');
    expect(b.grantAtLeast(other, 'EDITOR', owner, now, 'INVITATION')).toBe(true);
    expect(b.explicitRole(other)).toBe('EDITOR');
    expect(b.grantAtLeast(owner, 'VIEWER', owner, now, 'SHARE_LINK')).toBe(false);
    expect(b.explicitRole(owner)).toBeNull();
  });

  it('updates metadata with optimistic concurrency', () => {
    const b = board();
    b.update({ name: BoardName.create('Roadmap 2027') }, 1, owner, now);
    expect(b.version).toBe(2);
    expect(b.pullDomainEvents()[0]).toBeInstanceOf(BoardRenamed);
    expect(() => b.update({ name: BoardName.create('Stale') }, 1, owner, now)).toThrow(
      BoardVersionConflictException,
    );
  });

  it('does not bump the version when nothing changes', () => {
    const b = board();
    b.update(
      { name: BoardName.create('Roadmap'), description: BoardDescription.create('') },
      1,
      owner,
      now,
    );
    expect(b.version).toBe(1);
  });

  it('is read-only while archived and can be restored', () => {
    const b = board();
    b.archive(owner, now);
    expect(b.status).toBe('ARCHIVED');
    expect(b.pullDomainEvents()[0]).toBeInstanceOf(BoardArchived);
    expect(() => b.update({ name: BoardName.create('x') }, b.version, owner, now)).toThrow(
      BoardArchivedException,
    );
    b.restoreFromArchive(owner, now);
    expect(b.status).toBe('ACTIVE');
  });

  it('behaves as missing once deleted', () => {
    const b = board();
    b.delete(owner, now);
    expect(() => b.archive(owner, now)).toThrow(BoardNotFoundException);
    expect(() =>
      b.duplicate({
        newId: BoardId.generate(),
        ownerId: owner,
        name: BoardName.create('Copy'),
        now,
      }),
    ).toThrow(BoardNotFoundException);
  });

  it('duplicates metadata into a new active board owned by the actor', () => {
    const b = board('PRIVATE');
    b.archive(owner, now);
    const copy = b.duplicate({
      newId: BoardId.generate(),
      ownerId: other,
      name: BoardName.create('Copy'),
      now,
    });
    expect(copy.id).not.toBe(b.id);
    expect(copy.ownerId).toBe(other);
    expect(copy.status).toBe('ACTIVE');
    expect(copy.version).toBe(1);
    expect(copy.visibility).toBe('PRIVATE');
    expect(copy.pullDomainEvents()[0]).toBeInstanceOf(BoardDuplicated);
  });
});

describe('BoardAccessPolicy', () => {
  const target = (visibility: BoardVisibility, status: BoardStatus = 'ACTIVE') => ({
    ownerId: owner,
    visibility,
    status,
  });

  it.each([
    // visibility, workspace role, expected board role
    ['WORKSPACE', 'OWNER', 'OWNER'],
    ['WORKSPACE', 'ADMIN', 'OWNER'],
    ['WORKSPACE', 'MEMBER', 'VIEWER'],
    ['WORKSPACE', 'GUEST', null],
    ['WORKSPACE', null, null],
    ['PRIVATE', 'OWNER', null],
    ['PRIVATE', 'ADMIN', null],
    ['PRIVATE', 'MEMBER', null],
  ] as const)('%s board, workspace %s → %s', (visibility, workspaceRole, expected) => {
    expect(
      BoardAccessPolicy.resolveRole(target(visibility), { userId: other, workspaceRole }),
    ).toBe(expected);
  });

  it('the board owner keeps OWNER on private boards while still a workspace member', () => {
    expect(
      BoardAccessPolicy.resolveRole(target('PRIVATE'), { userId: owner, workspaceRole: 'MEMBER' }),
    ).toBe('OWNER');
    expect(
      BoardAccessPolicy.resolveRole(target('PRIVATE'), { userId: owner, workspaceRole: null }),
    ).toBeNull();
  });

  it('follows the permission matrix', () => {
    expect(BoardAccessPolicy.permissions('OWNER', 'ACTIVE')).toEqual({
      canView: true,
      canEdit: true,
      canComment: true,
      canManage: true,
      canDelete: true,
    });
    expect(BoardAccessPolicy.permissions('EDITOR', 'ACTIVE')).toMatchObject({
      canEdit: true,
      canManage: false,
    });
    expect(BoardAccessPolicy.permissions('COMMENTER', 'ACTIVE')).toMatchObject({
      canEdit: false,
      canComment: true,
    });
    expect(BoardAccessPolicy.permissions('VIEWER', 'ACTIVE')).toMatchObject({
      canView: true,
      canComment: false,
    });
  });

  it('makes archived boards read-only but manageable by owners', () => {
    expect(BoardAccessPolicy.permissions('OWNER', 'ARCHIVED')).toEqual({
      canView: true,
      canEdit: false,
      canComment: false,
      canManage: true,
      canDelete: true,
    });
  });

  it('grants nothing on deleted boards', () => {
    expect(
      BoardAccessPolicy.evaluate(target('WORKSPACE', 'DELETED'), {
        userId: owner,
        workspaceRole: 'OWNER',
      }),
    ).toMatchObject({
      role: null,
      canView: false,
    });
  });
});

describe('Board permissions (spec 12)', () => {
  it('grants, changes and revokes explicit roles with events', () => {
    const b = board();
    b.grantPermission(other, 'EDITOR', owner, now);
    expect(b.explicitRole(other)).toBe('EDITOR');
    b.grantPermission(other, 'EDITOR', owner, now); // unchanged: no event
    b.grantPermission(other, 'VIEWER', owner, now);
    b.revokePermission(other, owner, now);
    expect(b.explicitRole(other)).toBeNull();
    expect(b.pullDomainEvents()).toEqual([
      expect.any(BoardPermissionGranted),
      expect.any(BoardPermissionChanged),
      expect.any(BoardPermissionRevoked),
    ]);
    expect(b.permissionsChanged).toBe(true);
    expect(b.version).toBe(1); // metadata version untouched
  });

  it('never grants ownership and never touches the owner', () => {
    const b = board();
    expect(() => b.grantPermission(other, 'OWNER', owner, now)).toThrow(InvalidBoardRoleException);
    expect(() => b.grantPermission(owner, 'VIEWER', owner, now)).toThrow(
      OwnerPermissionImmutableException,
    );
    expect(() => b.revokePermission(other, owner, now)).toThrow(BoardPermissionNotFoundException);
  });

  it('cannot share an archived board, but access can still be removed', () => {
    const b = board();
    b.grantPermission(other, 'EDITOR', owner, now);
    b.archive(owner, now);
    expect(() => b.grantPermission(UserId.generate(), 'VIEWER', owner, now)).toThrow(
      BoardArchivedException,
    );
    b.revokePermission(other, owner, now);
  });

  it('uses the stronger of the workspace-derived and the explicit role', () => {
    const shared = board();
    const privateBoard = board('PRIVATE');
    const as = (
      target: Board,
      workspaceRole: 'MEMBER' | 'GUEST' | 'ADMIN',
      explicitRole: 'EDITOR' | 'VIEWER' | null,
    ) => BoardAccessPolicy.evaluate(target, { userId: other, workspaceRole, explicitRole }).role;
    expect(as(shared, 'MEMBER', 'EDITOR')).toBe('EDITOR');
    expect(as(shared, 'ADMIN', 'VIEWER')).toBe('OWNER');
    // Explicit permissions open private boards and give guests access…
    expect(as(privateBoard, 'MEMBER', 'VIEWER')).toBe('VIEWER');
    expect(as(shared, 'GUEST', 'EDITOR')).toBe('EDITOR');
    expect(as(privateBoard, 'ADMIN', null)).toBeNull();
    // …but never without workspace membership.
    expect(
      BoardAccessPolicy.evaluate(shared, {
        userId: other,
        workspaceRole: null,
        explicitRole: 'EDITOR',
      }).role,
    ).toBeNull();
  });

  describe('Board kind', () => {
    it('is set on creation and kept by duplicate()', () => {
      const mindMap = board('WORKSPACE', 'MIND_MAP');
      expect(mindMap.kind).toBe('MIND_MAP');
      const copy = mindMap.duplicate({
        newId: BoardId.generate(),
        ownerId: other,
        name: BoardName.create('Copy'),
        now,
      });
      expect(copy.kind).toBe('MIND_MAP');
    });
  });
});
