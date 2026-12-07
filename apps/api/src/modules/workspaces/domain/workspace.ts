import { AggregateRoot, type UserId } from '../../../shared/domain';
import {
  WorkspaceCreated,
  WorkspaceDeleted,
  WorkspaceMemberJoined,
  WorkspaceMemberRemoved,
  WorkspaceMemberRoleChanged,
  WorkspaceOwnershipTransferred,
  WorkspaceRenamed,
} from './workspace.events';
import {
  AlreadyWorkspaceMemberException,
  OwnerCannotLeaveException,
  OwnerRoleImmutableException,
  WorkspaceMemberNotFoundException,
  WorkspaceNotFoundException,
  WorkspacePermissionDeniedException,
} from './workspace.exceptions';
import type { WorkspaceId } from './workspace-ids';
import type { WorkspaceName } from './workspace-name';
import { type AssignableWorkspaceRole, type WorkspaceRole, WorkspaceRoles } from './workspace-role';

export interface WorkspaceMember {
  readonly userId: UserId;
  readonly role: WorkspaceRole;
  readonly joinedAt: Date;
}

export interface WorkspaceProps {
  id: WorkspaceId;
  name: WorkspaceName;
  members: WorkspaceMember[];
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  /** Optimistic concurrency token, incremented on every persisted change. */
  version: number;
}

/**
 * Workspace with its memberships. Invariants: exactly one OWNER; no duplicate memberships;
 * only owners/admins manage members; a deleted workspace accepts no changes.
 */
export class Workspace extends AggregateRoot<WorkspaceId> {
  private readonly members = new Map<UserId, WorkspaceMember>();
  private constructor(
    private props: Omit<WorkspaceProps, 'members'>,
    members: WorkspaceMember[],
  ) {
    super(props.id);
    for (const member of members) this.members.set(member.userId, member);
  }

  static create(input: {
    id: WorkspaceId;
    name: WorkspaceName;
    ownerId: UserId;
    now: Date;
  }): Workspace {
    const workspace = new Workspace(
      {
        id: input.id,
        name: input.name,
        createdAt: input.now,
        updatedAt: input.now,
        deletedAt: null,
        version: 0,
      },
      [{ userId: input.ownerId, role: 'OWNER', joinedAt: input.now }],
    );
    workspace.raise(new WorkspaceCreated(input.id, input.ownerId, input.now));
    return workspace;
  }

  static restore(props: WorkspaceProps): Workspace {
    const { members, ...rest } = props;
    return new Workspace({ ...rest }, members);
  }

  get name(): WorkspaceName {
    return this.props.name;
  }

  get version(): number {
    return this.props.version;
  }

  get isDeleted(): boolean {
    return this.props.deletedAt !== null;
  }

  /** Called by the repository after a successful save. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  toSnapshot(): Readonly<WorkspaceProps> {
    return { ...this.props, members: [...this.members.values()] };
  }

  roleOf(userId: UserId): WorkspaceRole | null {
    if (this.isDeleted) return null;
    return this.members.get(userId)?.role ?? null;
  }

  /** Throws WorkspaceNotFound for deleted workspaces and non-members (no existence leak). */
  requireMember(userId: UserId): WorkspaceRole {
    const role = this.roleOf(userId);
    if (!role) throw new WorkspaceNotFoundException();
    return role;
  }

  rename(actorId: UserId, name: WorkspaceName, now: Date): void {
    this.requireManager(actorId, 'rename the workspace');
    if (name.equals(this.props.name)) return;
    this.props = { ...this.props, name, updatedAt: now };
    this.raise(new WorkspaceRenamed(this.id, actorId, now));
  }

  delete(actorId: UserId, now: Date): void {
    if (this.requireMember(actorId) !== 'OWNER') {
      throw new WorkspacePermissionDeniedException('delete the workspace');
    }
    this.props = { ...this.props, deletedAt: now, updatedAt: now };
    this.raise(new WorkspaceDeleted(this.id, actorId, now));
  }

  /** Who may invite with a given role: owners anyone, admins only members and guests. */
  assertCanInvite(actorId: UserId, role: AssignableWorkspaceRole): void {
    const actorRole = this.requireManager(actorId, 'invite members');
    if (role === 'ADMIN' && actorRole !== 'OWNER') {
      throw new WorkspacePermissionDeniedException('invite administrators');
    }
  }

  /** Adds an accepted invitee. */
  join(
    userId: UserId,
    role: AssignableWorkspaceRole,
    invitedBy: UserId,
    now: Date,
    invitationId: string | null = null,
  ): void {
    if (this.isDeleted) throw new WorkspaceNotFoundException();
    if (this.members.has(userId)) throw new AlreadyWorkspaceMemberException();
    this.members.set(userId, { userId, role, joinedAt: now });
    this.touch(now);
    this.raise(new WorkspaceMemberJoined(this.id, invitedBy, now, userId, role, invitationId));
  }

  changeMemberRole(
    actorId: UserId,
    targetId: UserId,
    role: AssignableWorkspaceRole,
    now: Date,
  ): void {
    const actorRole = this.requireManager(actorId, 'change member roles');
    const target = this.requireTarget(targetId);
    if (target.role === 'OWNER') throw new OwnerRoleImmutableException();
    if (actorRole !== 'OWNER' && (target.role === 'ADMIN' || role === 'ADMIN')) {
      throw new WorkspacePermissionDeniedException('manage administrators');
    }
    if (target.role === role) return;
    this.members.set(targetId, { ...target, role });
    this.touch(now);
    this.raise(new WorkspaceMemberRoleChanged(this.id, actorId, now, targetId, role));
  }

  removeMember(actorId: UserId, targetId: UserId, now: Date): void {
    const actorRole = this.requireManager(actorId, 'remove members');
    const target = this.requireTarget(targetId);
    if (target.role === 'OWNER') throw new OwnerCannotLeaveException();
    if (actorRole !== 'OWNER' && target.role === 'ADMIN') {
      throw new WorkspacePermissionDeniedException('remove administrators');
    }
    this.members.delete(targetId);
    this.touch(now);
    this.raise(new WorkspaceMemberRemoved(this.id, actorId, now, targetId, 'REMOVED'));
  }

  leave(userId: UserId, now: Date): void {
    if (this.requireMember(userId) === 'OWNER') throw new OwnerCannotLeaveException();
    this.members.delete(userId);
    this.touch(now);
    this.raise(new WorkspaceMemberRemoved(this.id, userId, now, userId, 'LEFT'));
  }

  /** The previous owner stays as an administrator. */
  transferOwnership(actorId: UserId, newOwnerId: UserId, now: Date): void {
    if (this.requireMember(actorId) !== 'OWNER') {
      throw new WorkspacePermissionDeniedException('transfer ownership');
    }
    const target = this.requireTarget(newOwnerId);
    if (target.userId === actorId) return;
    const previous = this.members.get(actorId)!;
    this.members.set(actorId, { ...previous, role: 'ADMIN' });
    this.members.set(newOwnerId, { ...target, role: 'OWNER' });
    this.touch(now);
    this.raise(new WorkspaceOwnershipTransferred(this.id, actorId, now, newOwnerId));
  }

  private requireManager(actorId: UserId, action: string): WorkspaceRole {
    const role = this.requireMember(actorId);
    if (!WorkspaceRoles.isManager(role)) throw new WorkspacePermissionDeniedException(action);
    return role;
  }

  private requireTarget(userId: UserId): WorkspaceMember {
    const member = this.members.get(userId);
    if (!member) throw new WorkspaceMemberNotFoundException();
    return member;
  }

  private touch(now: Date): void {
    this.props = { ...this.props, updatedAt: now };
  }
}
