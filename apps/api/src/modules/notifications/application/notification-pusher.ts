import { ServerEvent } from '@board/contracts';
import { Inject, Injectable } from '@nestjs/common';

import {
  TRANSACTION_MANAGER,
  type TransactionManager,
  USER_CHANNEL,
  type UserChannel,
} from '../../../shared/application';
import { NOTIFICATION_READ_MODEL, type NotificationReadModel } from '../domain';

/** Pushes notification changes to the user's open connections once the data is committed. */
@Injectable()
export class NotificationPusher {
  constructor(
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(NOTIFICATION_READ_MODEL) private readonly readModel: NotificationReadModel,
    @Inject(USER_CHANNEL) private readonly channel: UserChannel,
  ) {}

  /** `notification:created` with the new notification and the current unread count. */
  created(userId: string, notificationId: string): void {
    this.tx.afterCommit(async () => {
      const [notification, unreadCount] = await Promise.all([
        this.readModel.get(notificationId),
        this.readModel.unreadCount(userId),
      ]);
      if (!notification) return;
      this.channel.emitToUser(userId, ServerEvent.notificationCreated, {
        notification,
        unreadCount,
      });
    });
  }

  /** `notifications:changed` (read or deleted) with each user's current unread count. */
  changed(userIds: readonly string[]): void {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;
    this.tx.afterCommit(async () => {
      for (const userId of unique) {
        const unreadCount = await this.readModel.unreadCount(userId);
        this.channel.emitToUser(userId, ServerEvent.notificationsChanged, { unreadCount });
      }
    });
  }
}
