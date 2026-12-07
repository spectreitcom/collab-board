import { Inject, Injectable } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  OUTBOX,
  type Outbox,
  type OutboxableDomainEvent,
  SECURE_TOKENS,
  type SecureTokens,
  toIntegrationEvent,
  TRANSACTION_MANAGER,
  type TransactionManager,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../../shared/application';
import { Email, UserId } from '../../../shared/domain';
import {
  AlreadyWorkspaceMemberException,
  type AssignableWorkspaceRole,
  INVITATION_REPOSITORY,
  InvitationId,
  InvitationNotFoundException,
  Workspace,
  WorkspaceId,
  WorkspaceInvitation,
  type WorkspaceInvitationRepository,
  WorkspaceMemberNotFoundException,
  WorkspaceName,
  WORKSPACE_REPOSITORY,
  type WorkspaceRepository,
} from '../domain';
import type { WorkspaceInvitationView, WorkspaceView } from './ports';
import { WorkspaceLoader } from './workspace-loader';

/** Ids of authenticated users come from verified tokens; ids from URLs are validated. */
function asUserId(raw: string): UserId {
  const id = UserId.parse(raw);
  if (!id) throw new WorkspaceMemberNotFoundException();
  return id;
}

/** Saves aggregates and enqueues their domain events in one transaction. */
@Injectable()
export class WorkspaceUnitOfWork {
  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly workspaces: WorkspaceRepository,
    @Inject(INVITATION_REPOSITORY) private readonly invitations: WorkspaceInvitationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(OUTBOX) private readonly outbox: Outbox,
  ) {}

  async commit(changes: {
    workspace?: Workspace;
    invitations?: WorkspaceInvitation[];
  }): Promise<void> {
    await this.tx.run(async () => {
      const events: OutboxableDomainEvent[] = [];
      if (changes.workspace) {
        await this.workspaces.save(changes.workspace);
        events.push(...(changes.workspace.pullDomainEvents() as OutboxableDomainEvent[]));
      }
      for (const invitation of changes.invitations ?? []) {
        await this.invitations.save(invitation);
        events.push(...(invitation.pullDomainEvents() as OutboxableDomainEvent[]));
      }
      await this.outbox.enqueue(events.map(toIntegrationEvent));
    });
  }
}

export function toInvitationView(invitation: WorkspaceInvitation): WorkspaceInvitationView {
  const s = invitation.toSnapshot();
  return {
    id: s.id,
    email: s.email.value,
    role: s.role,
    invitedBy: s.invitedBy,
    expiresAt: s.expiresAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------

export class CreateWorkspaceCommand {
  constructor(
    readonly actorId: string,
    readonly name: string,
  ) {}
}

@CommandHandler(CreateWorkspaceCommand)
export class CreateWorkspaceHandler implements ICommandHandler<
  CreateWorkspaceCommand,
  WorkspaceView
> {
  constructor(
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: CreateWorkspaceCommand): Promise<WorkspaceView> {
    const now = this.clock.now();
    const workspace = Workspace.create({
      id: WorkspaceId.generate(),
      name: WorkspaceName.create(command.name),
      ownerId: asUserId(command.actorId),
      now,
    });
    await this.uow.commit({ workspace });
    return {
      id: workspace.id,
      name: workspace.name.value,
      role: 'OWNER',
      memberCount: 1,
      createdAt: now.toISOString(),
    };
  }
}

export class RenameWorkspaceCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly name: string,
  ) {}
}

@CommandHandler(RenameWorkspaceCommand)
export class RenameWorkspaceHandler implements ICommandHandler<RenameWorkspaceCommand, void> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RenameWorkspaceCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    workspace.rename(
      asUserId(command.actorId),
      WorkspaceName.create(command.name),
      this.clock.now(),
    );
    await this.uow.commit({ workspace });
  }
}

export class DeleteWorkspaceCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
  ) {}
}

/** Soft delete; `workspaces.workspace-deleted` makes the Boards module delete its boards (outbox). */
@CommandHandler(DeleteWorkspaceCommand)
export class DeleteWorkspaceHandler implements ICommandHandler<DeleteWorkspaceCommand, void> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: DeleteWorkspaceCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    workspace.delete(asUserId(command.actorId), this.clock.now());
    await this.uow.commit({ workspace });
  }
}

export class InviteWorkspaceMemberCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly email: string,
    readonly role: AssignableWorkspaceRole,
  ) {}
}

export interface CreatedInvitation {
  invitation: WorkspaceInvitationView;
  /** Shown once to the inviter; only its hash is stored. */
  token: string;
}

/** Re-inviting the same address replaces the previous pending invitation. */
@CommandHandler(InviteWorkspaceMemberCommand)
export class InviteWorkspaceMemberHandler implements ICommandHandler<
  InviteWorkspaceMemberCommand,
  CreatedInvitation
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(INVITATION_REPOSITORY) private readonly invitations: WorkspaceInvitationRepository,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: InviteWorkspaceMemberCommand): Promise<CreatedInvitation> {
    const actorId = asUserId(command.actorId);
    const workspace = await this.loader.load(command.workspaceId);
    workspace.assertCanInvite(actorId, command.role);

    const email = Email.create(command.email);
    const existingUser = await this.users.findByEmail(email.value);
    if (existingUser && workspace.roleOf(existingUser.id as UserId))
      throw new AlreadyWorkspaceMemberException();

    const now = this.clock.now();
    const previous = await this.invitations.findPendingByEmail(workspace.id, email, now);
    previous.forEach((invitation) => invitation.revoke(now));

    const { token, hash } = this.tokens.generate();
    const invitation = WorkspaceInvitation.create({
      id: InvitationId.generate(),
      workspaceId: workspace.id,
      email,
      role: command.role,
      tokenHash: hash,
      invitedBy: actorId,
      now,
    });
    await this.uow.commit({ invitations: [...previous, invitation] });
    return { invitation: toInvitationView(invitation), token };
  }
}

export class RevokeWorkspaceInvitationCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly invitationId: string,
  ) {}
}

@CommandHandler(RevokeWorkspaceInvitationCommand)
export class RevokeWorkspaceInvitationHandler implements ICommandHandler<
  RevokeWorkspaceInvitationCommand,
  void
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(INVITATION_REPOSITORY) private readonly invitations: WorkspaceInvitationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RevokeWorkspaceInvitationCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    workspace.assertCanInvite(asUserId(command.actorId), 'MEMBER');
    const id = InvitationId.parse(command.invitationId);
    const invitation = id ? await this.invitations.findById(id) : null;
    if (!invitation || invitation.workspaceId !== workspace.id)
      throw new InvitationNotFoundException();
    invitation.revoke(this.clock.now());
    await this.uow.commit({ invitations: [invitation] });
  }
}

export class AcceptWorkspaceInvitationCommand {
  constructor(
    readonly actorId: string,
    readonly ref: { token: string } | { invitationId: string },
  ) {}
}

@CommandHandler(AcceptWorkspaceInvitationCommand)
export class AcceptWorkspaceInvitationHandler implements ICommandHandler<
  AcceptWorkspaceInvitationCommand,
  { workspaceId: string }
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(INVITATION_REPOSITORY) private readonly invitations: WorkspaceInvitationRepository,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SECURE_TOKENS) private readonly tokens: SecureTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: AcceptWorkspaceInvitationCommand): Promise<{ workspaceId: string }> {
    const actorId = asUserId(command.actorId);
    const invitation = await this.find(command.ref);
    if (!invitation) throw new InvitationNotFoundException();
    const [user] = await this.users.findByIds([actorId]);
    if (!user) throw new InvitationNotFoundException();

    const now = this.clock.now();
    const workspace = await this.loader.load(invitation.workspaceId);
    invitation.accept(actorId, Email.create(user.email), now);
    workspace.join(actorId, invitation.role, invitation.invitedBy, now, invitation.id);
    await this.uow.commit({ workspace, invitations: [invitation] });
    return { workspaceId: workspace.id };
  }

  private find(ref: AcceptWorkspaceInvitationCommand['ref']): Promise<WorkspaceInvitation | null> {
    if ('token' in ref) return this.invitations.findByTokenHash(this.tokens.hash(ref.token));
    const id = InvitationId.parse(ref.invitationId);
    return id ? this.invitations.findById(id) : Promise.resolve(null);
  }
}

export class ChangeWorkspaceMemberRoleCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly memberId: string,
    readonly role: AssignableWorkspaceRole,
  ) {}
}

@CommandHandler(ChangeWorkspaceMemberRoleCommand)
export class ChangeWorkspaceMemberRoleHandler implements ICommandHandler<
  ChangeWorkspaceMemberRoleCommand,
  void
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: ChangeWorkspaceMemberRoleCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    workspace.changeMemberRole(
      asUserId(command.actorId),
      asUserId(command.memberId),
      command.role,
      this.clock.now(),
    );
    await this.uow.commit({ workspace });
  }
}

export class RemoveWorkspaceMemberCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly memberId: string,
  ) {}
}

/** Removing yourself is leaving. */
@CommandHandler(RemoveWorkspaceMemberCommand)
export class RemoveWorkspaceMemberHandler implements ICommandHandler<
  RemoveWorkspaceMemberCommand,
  void
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: RemoveWorkspaceMemberCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    const actorId = asUserId(command.actorId);
    const memberId = asUserId(command.memberId);
    if (actorId === memberId) workspace.leave(actorId, this.clock.now());
    else workspace.removeMember(actorId, memberId, this.clock.now());
    await this.uow.commit({ workspace });
  }
}

export class TransferWorkspaceOwnershipCommand {
  constructor(
    readonly actorId: string,
    readonly workspaceId: string,
    readonly newOwnerId: string,
  ) {}
}

@CommandHandler(TransferWorkspaceOwnershipCommand)
export class TransferWorkspaceOwnershipHandler implements ICommandHandler<
  TransferWorkspaceOwnershipCommand,
  void
> {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: TransferWorkspaceOwnershipCommand): Promise<void> {
    const workspace = await this.loader.load(command.workspaceId);
    workspace.transferOwnership(
      asUserId(command.actorId),
      asUserId(command.newOwnerId),
      this.clock.now(),
    );
    await this.uow.commit({ workspace });
  }
}
