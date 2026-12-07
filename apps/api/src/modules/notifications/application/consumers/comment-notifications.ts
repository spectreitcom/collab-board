import { MENTION_TOKEN, NOTIFICATION_EXCERPT_MAX_LENGTH } from '@board/contracts';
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
import {
  NOTIFICATION_REPOSITORY,
  type NotificationActor,
  type NotificationKind,
  type NotificationRepository,
} from '../../domain';
import { CreateNotificationCommand } from '../commands';
import { NotificationPusher } from '../notification-pusher';

const ELLIPSIS = '…';

/** Cuts the text to the contract limit (ellipsis included) without splitting a surrogate pair. */
export function truncateExcerpt(text: string): string {
  const max = NOTIFICATION_EXCERPT_MAX_LENGTH;
  if (text.length <= max) return text;
  let end = max - ELLIPSIS.length;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end).trimEnd()}${ELLIPSIS}`;
}

interface CommentAddedPayload {
  threadId: string;
  boardId: string;
  commentId: string;
  actorId: string;
  isReply: boolean;
  mentionedUserIds: string[];
  participantIds: string[];
  excerptSource: string;
}

interface CommentEditedPayload {
  threadId: string;
  boardId: string;
  commentId: string;
  actorId: string;
  newlyMentioned: string[];
  excerptSource: string;
}

/**
 * Comment events → USER_MENTION / COMMENT_REPLY notifications. Idempotent under redelivery: every notification uses the
 * event id as `sourceEventId` (one per event and recipient), and deleting by subject is repeatable.
 */
@Injectable()
export class NotifyComments implements OnModuleInit {
  constructor(
    @Inject(OUTBOX_HANDLER_REGISTRY) private readonly registry: OutboxHandlerRegistry,
    @Inject(BOARD_DIRECTORY) private readonly boards: BoardDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    private readonly commands: CommandBus,
    private readonly pusher: NotificationPusher,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'notifications.comment-added',
      eventType: 'comments.comment-added',
      handle: (event) => this.onAdded(event),
    });
    this.registry.register({
      name: 'notifications.comment-edited',
      eventType: 'comments.comment-edited',
      handle: (event) => this.onEdited(event),
    });
    this.registry.register({
      name: 'notifications.comment-thread-deleted',
      eventType: 'comments.comment-thread-deleted',
      handle: (event) => this.onThreadDeleted(event),
    });
  }

  private async onAdded(event: DeliveredEvent): Promise<void> {
    const p = event.payload as unknown as CommentAddedPayload;
    const mentioned = new Set(p.mentionedUserIds);
    const replyTo = p.isReply ? p.participantIds.filter((id) => !mentioned.has(id)) : [];
    await this.notify(event, p, [
      ...[...mentioned].map((id) => ({ id, type: 'USER_MENTION' as const })),
      ...[...new Set(replyTo)].map((id) => ({ id, type: 'COMMENT_REPLY' as const })),
    ]);
  }

  private async onEdited(event: DeliveredEvent): Promise<void> {
    const p = event.payload as unknown as CommentEditedPayload;
    await this.notify(
      event,
      p,
      [...new Set(p.newlyMentioned)].map((id) => ({ id, type: 'USER_MENTION' as const })),
    );
  }

  private async onThreadDeleted(event: DeliveredEvent): Promise<void> {
    const { threadId } = event.payload as { threadId: string };
    this.pusher.changed(await this.notifications.deleteBySubject(threadId));
  }

  private async notify(
    event: DeliveredEvent,
    p: {
      threadId: string;
      boardId: string;
      commentId: string;
      actorId: string;
      excerptSource: string;
    },
    recipients: { id: string; type: Extract<NotificationKind, 'USER_MENTION' | 'COMMENT_REPLY'> }[],
  ): Promise<void> {
    const targets = recipients.filter((r) => r.id !== p.actorId);
    if (targets.length === 0) return;
    const board = await this.boards.describe(p.boardId);
    if (!board) return;
    const tokenIds = [...p.excerptSource.matchAll(MENTION_TOKEN)].map((m) => m[1] ?? '');
    const found = await this.users.findByIds([...new Set([p.actorId, ...tokenIds])]);
    const names = new Map(found.map((u) => [u.id, u.displayName]));
    const actorUser = names.has(p.actorId) ? p.actorId : null;
    const actor: NotificationActor | null = actorUser
      ? { id: actorUser, displayName: names.get(actorUser) ?? '' }
      : null;
    const excerpt = truncateExcerpt(
      p.excerptSource
        .replace(MENTION_TOKEN, (_t, id: string) => `@${names.get(id) ?? 'deleted user'}`)
        .trim(),
    );
    for (const target of targets) {
      const access = await this.boards.access(p.boardId, target.id);
      if (!access?.canView) continue;
      await this.commands.execute(
        new CreateNotificationCommand({
          userId: target.id,
          type: target.type,
          actor,
          data: {
            boardId: board.id,
            boardName: board.name,
            threadId: p.threadId,
            commentId: p.commentId,
            excerpt,
          },
          subjectId: p.threadId,
          sourceEventId: event.id,
        }),
      );
    }
  }
}
