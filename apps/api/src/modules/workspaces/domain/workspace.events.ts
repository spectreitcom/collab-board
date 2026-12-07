import type { DomainEvent, UserId } from '../../../shared/domain';
import type { WorkspaceRole } from './workspace-role';
import type { InvitationId, WorkspaceId } from './workspace-ids';

abstract class WorkspaceEvent implements DomainEvent {
  abstract readonly eventName: string;
  readonly aggregateType = 'Workspace';
  constructor(
    readonly workspaceId: WorkspaceId,
    readonly actorId: UserId,
    readonly occurredAt: Date,
  ) {}
  get aggregateId(): string {
    return this.workspaceId;
  }
}

export class WorkspaceCreated extends WorkspaceEvent {
  readonly eventName = 'workspaces.workspace-created';
}

export class WorkspaceRenamed extends WorkspaceEvent {
  readonly eventName = 'workspaces.workspace-renamed';
}

export class WorkspaceDeleted extends WorkspaceEvent {
  readonly eventName = 'workspaces.workspace-deleted';
}

export class WorkspaceMemberJoined extends WorkspaceEvent {
  readonly eventName = 'workspaces.member-joined';
  constructor(
    workspaceId: WorkspaceId,
    actorId: UserId,
    occurredAt: Date,
    readonly userId: UserId,
    readonly role: WorkspaceRole,
    /** Set only when the member joined by accepting an invitation. */
    readonly invitationId: string | null,
  ) {
    super(workspaceId, actorId, occurredAt);
  }
}

export class WorkspaceMemberRemoved extends WorkspaceEvent {
  readonly eventName = 'workspaces.member-removed';
  constructor(
    workspaceId: WorkspaceId,
    actorId: UserId,
    occurredAt: Date,
    readonly userId: UserId,
    readonly reason: 'REMOVED' | 'LEFT',
  ) {
    super(workspaceId, actorId, occurredAt);
  }
}

export class WorkspaceMemberRoleChanged extends WorkspaceEvent {
  readonly eventName = 'workspaces.member-role-changed';
  constructor(
    workspaceId: WorkspaceId,
    actorId: UserId,
    occurredAt: Date,
    readonly userId: UserId,
    readonly role: WorkspaceRole,
  ) {
    super(workspaceId, actorId, occurredAt);
  }
}

export class WorkspaceOwnershipTransferred extends WorkspaceEvent {
  readonly eventName = 'workspaces.ownership-transferred';
  constructor(
    workspaceId: WorkspaceId,
    actorId: UserId,
    occurredAt: Date,
    readonly newOwnerId: UserId,
  ) {
    super(workspaceId, actorId, occurredAt);
  }
}

export class WorkspaceMemberInvited implements DomainEvent {
  readonly eventName = 'workspaces.member-invited';
  readonly aggregateType = 'WorkspaceInvitation';
  constructor(
    readonly invitationId: InvitationId,
    readonly workspaceId: WorkspaceId,
    readonly email: string,
    readonly role: WorkspaceRole,
    readonly actorId: UserId,
    readonly occurredAt: Date,
  ) {}
  get aggregateId(): string {
    return this.invitationId;
  }
}
