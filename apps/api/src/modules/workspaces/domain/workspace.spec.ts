import { Email, UserId } from '../../../shared/domain';
import {
  AlreadyWorkspaceMemberException,
  InvitationEmailMismatchException,
  InvitationExpiredException,
  InvitationId,
  InvitationNotFoundException,
  INVITATION_TTL_MS,
  OwnerCannotLeaveException,
  OwnerRoleImmutableException,
  Workspace,
  WorkspaceDeleted,
  WorkspaceId,
  WorkspaceInvitation,
  WorkspaceMemberJoined,
  WorkspaceMemberNotFoundException,
  WorkspaceName,
  WorkspaceNotFoundException,
  WorkspaceOwnershipTransferred,
  WorkspacePermissionDeniedException,
} from './index';

const now = new Date('2026-12-01T10:00:00Z');
const owner = UserId.generate();
const admin = UserId.generate();
const member = UserId.generate();
const guest = UserId.generate();
const stranger = UserId.generate();

function workspace() {
  const ws = Workspace.create({
    id: WorkspaceId.generate(),
    name: WorkspaceName.create('Design'),
    ownerId: owner,
    now,
  });
  ws.join(admin, 'ADMIN', owner, now);
  ws.join(member, 'MEMBER', owner, now);
  ws.join(guest, 'GUEST', owner, now);
  ws.pullDomainEvents();
  return ws;
}

describe('Workspace.join', () => {
  it('raises member-joined carrying the invitation id', () => {
    const ws = workspace();
    const invitationId = InvitationId.generate();
    ws.join(stranger, 'MEMBER', owner, now, invitationId);
    const joined = ws.pullDomainEvents().find((e) => e instanceof WorkspaceMemberJoined);
    expect(joined).toMatchObject({ userId: stranger, invitationId });
  });

  it('carries a null invitation id when not joined through an invitation', () => {
    const ws = workspace();
    ws.join(stranger, 'GUEST', owner, now);
    const joined = ws.pullDomainEvents().find((e) => e instanceof WorkspaceMemberJoined);
    expect(joined).toMatchObject({ invitationId: null });
  });
});

describe('WorkspaceName', () => {
  it('trims and validates', () => {
    expect(WorkspaceName.create('  Team  ').value).toBe('Team');
    expect(() => WorkspaceName.create(' ')).toThrow();
    expect(() => WorkspaceName.create('x'.repeat(81))).toThrow();
  });
});

describe('Workspace', () => {
  it('makes the creator the single owner', () => {
    const ws = Workspace.create({
      id: WorkspaceId.generate(),
      name: WorkspaceName.create('A'),
      ownerId: owner,
      now,
    });
    expect(ws.roleOf(owner)).toBe('OWNER');
    expect(ws.toSnapshot().members).toHaveLength(1);
  });

  it('hides itself from non-members', () => {
    expect(() => workspace().requireMember(stranger)).toThrow(WorkspaceNotFoundException);
  });

  it('lets managers rename, but not members', () => {
    const ws = workspace();
    ws.rename(admin, WorkspaceName.create('Renamed'), now);
    expect(ws.name.value).toBe('Renamed');
    expect(() => ws.rename(member, WorkspaceName.create('Nope'), now)).toThrow(
      WorkspacePermissionDeniedException,
    );
  });

  it('prevents duplicate memberships', () => {
    expect(() => workspace().join(member, 'GUEST', owner, now)).toThrow(
      AlreadyWorkspaceMemberException,
    );
  });

  it('enforces who can invite with which role', () => {
    const ws = workspace();
    expect(() => ws.assertCanInvite(owner, 'ADMIN')).not.toThrow();
    expect(() => ws.assertCanInvite(admin, 'MEMBER')).not.toThrow();
    expect(() => ws.assertCanInvite(admin, 'ADMIN')).toThrow(WorkspacePermissionDeniedException);
    expect(() => ws.assertCanInvite(member, 'GUEST')).toThrow(WorkspacePermissionDeniedException);
  });

  it('changes roles within the manager hierarchy', () => {
    const ws = workspace();
    ws.changeMemberRole(admin, member, 'GUEST', now);
    expect(ws.roleOf(member)).toBe('GUEST');
    expect(() => ws.changeMemberRole(admin, member, 'ADMIN', now)).toThrow(
      WorkspacePermissionDeniedException,
    );
    expect(() => ws.changeMemberRole(owner, owner, 'ADMIN', now)).toThrow(
      OwnerRoleImmutableException,
    );
    ws.changeMemberRole(owner, member, 'ADMIN', now);
    expect(ws.roleOf(member)).toBe('ADMIN');
  });

  it('removes members but never the owner, and admins cannot remove admins', () => {
    const ws = workspace();
    expect(() => ws.removeMember(admin, owner, now)).toThrow(OwnerCannotLeaveException);
    ws.join(stranger, 'ADMIN', owner, now);
    expect(() => ws.removeMember(admin, stranger, now)).toThrow(WorkspacePermissionDeniedException);
    ws.removeMember(admin, guest, now);
    expect(ws.roleOf(guest)).toBeNull();
    expect(() => ws.removeMember(owner, guest, now)).toThrow(WorkspaceMemberNotFoundException);
  });

  it('does not let the owner leave until ownership is transferred', () => {
    const ws = workspace();
    expect(() => ws.leave(owner, now)).toThrow(OwnerCannotLeaveException);

    ws.transferOwnership(owner, member, now);
    expect(ws.roleOf(member)).toBe('OWNER');
    expect(ws.roleOf(owner)).toBe('ADMIN');
    expect(ws.toSnapshot().members.filter((m) => m.role === 'OWNER')).toHaveLength(1);
    expect(ws.pullDomainEvents().some((e) => e instanceof WorkspaceOwnershipTransferred)).toBe(
      true,
    );

    ws.leave(owner, now);
    expect(ws.roleOf(owner)).toBeNull();
  });

  it('only the owner can transfer ownership or delete', () => {
    const ws = workspace();
    expect(() => ws.transferOwnership(admin, member, now)).toThrow(
      WorkspacePermissionDeniedException,
    );
    expect(() => ws.delete(admin, now)).toThrow(WorkspacePermissionDeniedException);
    ws.delete(owner, now);
    expect(ws.isDeleted).toBe(true);
    expect(ws.roleOf(owner)).toBeNull();
    expect(ws.pullDomainEvents().some((e) => e instanceof WorkspaceDeleted)).toBe(true);
    expect(() => ws.rename(owner, WorkspaceName.create('x'), now)).toThrow(
      WorkspaceNotFoundException,
    );
  });
});

describe('WorkspaceInvitation', () => {
  const invite = () =>
    WorkspaceInvitation.create({
      id: InvitationId.generate(),
      workspaceId: WorkspaceId.generate(),
      email: Email.create('new@example.com'),
      role: 'MEMBER',
      tokenHash: 'h',
      invitedBy: owner,
      now,
    });

  it('keeps only persistent fields in its snapshot', () => {
    expect(Object.keys(invite().toSnapshot()).sort()).toEqual([
      'acceptedAt',
      'acceptedBy',
      'createdAt',
      'email',
      'expiresAt',
      'id',
      'invitedBy',
      'revokedAt',
      'role',
      'tokenHash',
      'workspaceId',
    ]);
  });

  it('expires after seven days', () => {
    const invitation = invite();
    expect(invitation.isPending(new Date(now.getTime() + INVITATION_TTL_MS - 1))).toBe(true);
    expect(() =>
      invitation.accept(
        member,
        Email.create('new@example.com'),
        new Date(now.getTime() + INVITATION_TTL_MS),
      ),
    ).toThrow(InvitationExpiredException);
  });

  it('can only be accepted by the invited email, once', () => {
    const invitation = invite();
    expect(() => invitation.accept(member, Email.create('other@example.com'), now)).toThrow(
      InvitationEmailMismatchException,
    );
    invitation.accept(member, Email.create('NEW@example.com'), now);
    expect(invitation.isPending(now)).toBe(false);
    expect(() => invitation.accept(member, Email.create('new@example.com'), now)).toThrow(
      InvitationNotFoundException,
    );
  });

  it('cannot be accepted after revocation', () => {
    const invitation = invite();
    invitation.revoke(now);
    expect(() => invitation.accept(member, Email.create('new@example.com'), now)).toThrow(
      InvitationNotFoundException,
    );
  });
});
