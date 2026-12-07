import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';

import {
  BOARD_DIRECTORY,
  type BoardDirectory,
  CLOCK,
  type Clock,
  type DeliveredEvent,
  OUTBOX_HANDLER_REGISTRY,
  type OutboxHandlerRegistry,
  USER_DIRECTORY,
  type UserDirectory,
  WORKSPACE_DIRECTORY,
  type WorkspaceDirectory,
} from '../../../../shared/application';
import {
  NOTIFICATION_REPOSITORY,
  type NotificationActor,
  type NotificationKind,
  type NotificationRepository,
} from '../../domain';
import { CreateNotificationCommand } from '../commands';
import { NotificationPusher } from '../notification-pusher';

export type CommandExecutor = Pick<CommandBus, 'execute'>;

/** The actor as shown in the notification (name as it was then); null when the user no longer exists. */
export async function resolveActor(
  users: UserDirectory,
  actorId: string,
): Promise<NotificationActor | null> {
  const [user] = await users.findByIds([actorId]);
  return user ? { id: user.id, displayName: user.displayName } : null;
}

interface InvitationNotice {
  event: DeliveredEvent;
  email: string;
  actorId: string;
  invitationId: string;
  type: Extract<NotificationKind, 'WORKSPACE_INVITATION' | 'BOARD_INVITATION'>;
  targetKey: 'workspaceId' | 'boardId';
  targetId: string;
  data: Record<string, unknown>;
}

/**
 * Shared by the invitation consumers: notifies the account behind the invited e-mail (none → nothing) and supersedes
 * the user's older unread invitations to the same target. Creating first keeps redelivery harmless: a duplicate
 * creates nothing and supersedes nothing.
 */
@Injectable()
export class InvitationNotifier {
  constructor(
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly commands: CommandBus,
    private readonly pusher: NotificationPusher,
  ) {}

  async notify(notice: InvitationNotice): Promise<void> {
    const recipient = await this.users.findByEmail(notice.email);
    if (!recipient) return;
    const actor = await resolveActor(this.users, notice.actorId);
    const id = await this.commands.execute<CreateNotificationCommand, string | null>(
      new CreateNotificationCommand({
        userId: recipient.id,
        type: notice.type,
        actor,
        data: { ...notice.data, invitationId: notice.invitationId },
        subjectId: notice.invitationId,
        sourceEventId: notice.event.id,
      }),
    );
    if (!id) return;
    const superseded = await this.notifications.markReadByTarget(
      recipient.id,
      notice.type,
      notice.targetKey,
      notice.targetId,
      id,
      this.clock.now(),
    );
    if (superseded > 0) this.pusher.changed([recipient.id]);
  }
}

/** `workspaces.member-invited` → WORKSPACE_INVITATION for the invited account. */
@Injectable()
export class NotifyWorkspaceInvited implements OnModuleInit {
  readonly name = 'notifications.workspace-invited';
  readonly eventType = 'workspaces.member-invited';

  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
    private readonly notifier: InvitationNotifier,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async handle(event: DeliveredEvent): Promise<void> {
    const p = event.payload as {
      invitationId: string;
      workspaceId: string;
      email: string;
      role: string;
      actorId: string;
    };
    const workspace = await this.workspaces.describe(p.workspaceId);
    if (!workspace) return;
    await this.notifier.notify({
      event,
      email: p.email,
      actorId: p.actorId,
      invitationId: p.invitationId,
      type: 'WORKSPACE_INVITATION',
      targetKey: 'workspaceId',
      targetId: workspace.id,
      data: { workspaceId: workspace.id, workspaceName: workspace.name, role: p.role },
    });
  }
}

/** `boards.board-invitation-created` → BOARD_INVITATION for the invited account. */
@Injectable()
export class NotifyBoardInvited implements OnModuleInit {
  readonly name = 'notifications.board-invited';
  readonly eventType = 'boards.board-invitation-created';

  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    private readonly notifier: InvitationNotifier,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async handle(event: DeliveredEvent): Promise<void> {
    const p = event.payload as {
      id: string;
      boardId: string;
      actorId: string;
      email: string;
      role: string;
    };
    const board = await this.boards.describe(p.boardId);
    if (!board) return;
    await this.notifier.notify({
      event,
      email: p.email,
      actorId: p.actorId,
      invitationId: p.id,
      type: 'BOARD_INVITATION',
      targetKey: 'boardId',
      targetId: board.id,
      data: { boardId: board.id, boardName: board.name, role: p.role },
    });
  }
}

/**
 * Accepting an invitation resolves its notification: `boards.board-invitation-accepted` (`id`, accepting `actorId`) and
 * `workspaces.member-joined` with an `invitationId`. A join without an invitation (e.g. creator, share link) resolves
 * nothing; a guest joined through a board invitation keeps the workspace invitation unread.
 */
@Injectable()
export class ResolveInvitationNotifications implements OnModuleInit {
  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly pusher: NotificationPusher,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'notifications.board-invitation-accepted',
      eventType: 'boards.board-invitation-accepted',
      handle: (event) => {
        const p = event.payload as { id: string; actorId: string };
        return this.resolve(p.actorId, p.id);
      },
    });
    this.registry.register({
      name: 'notifications.workspace-member-joined',
      eventType: 'workspaces.member-joined',
      handle: (event) => {
        const p = event.payload as { userId: string; invitationId: string | null };
        return p.invitationId ? this.resolve(p.userId, p.invitationId) : Promise.resolve();
      },
    });
  }

  private async resolve(userId: string, invitationId: string): Promise<void> {
    const affected = await this.notifications.markReadBySubject(
      userId,
      invitationId,
      this.clock.now(),
    );
    this.pusher.changed(affected);
  }
}
