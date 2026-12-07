import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';

import {
  BOARD_DIRECTORY,
  type BoardDirectory,
  type DeliveredEvent,
  OUTBOX_HANDLER_REGISTRY,
  type OutboxHandlerRegistry,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../../../shared/application';
import { CreateNotificationCommand } from '../commands';
import { resolveActor } from './invitation-notifications';

const PERMISSION_EVENTS = [
  'boards.board-permission-granted',
  'boards.board-permission-changed',
  'boards.board-permission-revoked',
];

/**
 * Tells a user their explicit board role was granted, changed or removed by someone else. Permissions that arrive
 * through an invitation or share link (`source` other than DIRECT) are already known to the user, and self-changes
 * are not news.
 */
@Injectable()
export class NotifyBoardPermissionChanged implements OnModuleInit {
  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    private readonly commands: CommandBus,
  ) {}

  onModuleInit(): void {
    for (const eventType of PERMISSION_EVENTS) {
      this.registry.register({
        name: `notifications.board-permission:${eventType}`,
        eventType,
        handle: (event) => this.handle(event),
      });
    }
  }

  async handle(event: DeliveredEvent): Promise<void> {
    const p = event.payload as {
      boardId: string;
      actorId: string;
      userId: string;
      role: string | null;
      source: string;
    };
    if (p.source !== 'DIRECT' || p.actorId === p.userId) return;
    const board = await this.boards.describe(p.boardId);
    if (!board) return;
    const actor = await resolveActor(this.users, p.actorId);
    await this.commands.execute(
      new CreateNotificationCommand({
        userId: p.userId,
        type: 'BOARD_PERMISSION_CHANGED',
        actor,
        data: { boardId: board.id, boardName: board.name, role: p.role },
        subjectId: board.id,
        sourceEventId: event.id,
      }),
    );
  }
}
