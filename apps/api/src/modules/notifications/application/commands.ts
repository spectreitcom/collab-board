import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../shared/application';
import {
  Notification,
  type NotificationActor,
  type NotificationData,
  NotificationId,
  type NotificationKind,
  NOTIFICATION_REPOSITORY,
  NotificationNotFoundException,
  type NotificationRepository,
} from '../domain';
import { NotificationPusher } from './notification-pusher';

export class CreateNotificationCommand {
  constructor(
    readonly input: {
      userId: string;
      type: NotificationKind;
      actor: NotificationActor | null;
      data: NotificationData;
      subjectId: string;
      sourceEventId: string;
    },
  ) {}
}

/** Returns the new id, or null when a notification for this source event and user already exists. */
@CommandHandler(CreateNotificationCommand)
export class CreateNotificationHandler implements ICommandHandler<
  CreateNotificationCommand,
  string | null
> {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly pusher: NotificationPusher,
  ) {}

  execute({ input }: CreateNotificationCommand): Promise<string | null> {
    return this.tx.run(async () => {
      const notification = Notification.create({
        ...input,
        id: NotificationId.generate(),
        now: this.clock.now(),
      });
      if (!(await this.notifications.insertIfAbsent(notification))) return null;
      this.pusher.created(notification.userId, notification.id);
      return notification.id;
    });
  }
}

export class MarkNotificationAsReadCommand {
  constructor(
    readonly userId: string,
    readonly notificationId: string,
  ) {}
}

@CommandHandler(MarkNotificationAsReadCommand)
export class MarkNotificationAsReadHandler implements ICommandHandler<
  MarkNotificationAsReadCommand,
  void
> {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly pusher: NotificationPusher,
  ) {}

  execute({ userId, notificationId }: MarkNotificationAsReadCommand): Promise<void> {
    return this.tx.run(async () => {
      const id = NotificationId.parse(notificationId);
      const notification = id ? await this.notifications.findOwned(id, userId) : null;
      if (!notification) throw new NotificationNotFoundException();
      notification.markRead(this.clock.now());
      await this.notifications.save(notification);
      this.pusher.changed([userId]);
    });
  }
}

export class MarkAllNotificationsAsReadCommand {
  constructor(readonly userId: string) {}
}

@CommandHandler(MarkAllNotificationsAsReadCommand)
export class MarkAllNotificationsAsReadHandler implements ICommandHandler<
  MarkAllNotificationsAsReadCommand,
  void
> {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly pusher: NotificationPusher,
  ) {}

  execute({ userId }: MarkAllNotificationsAsReadCommand): Promise<void> {
    return this.tx.run(async () => {
      await this.notifications.markAllRead(userId, this.clock.now());
      this.pusher.changed([userId]);
    });
  }
}

export class DeleteNotificationCommand {
  constructor(
    readonly userId: string,
    readonly notificationId: string,
  ) {}
}

@CommandHandler(DeleteNotificationCommand)
export class DeleteNotificationHandler implements ICommandHandler<DeleteNotificationCommand, void> {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    private readonly pusher: NotificationPusher,
  ) {}

  execute({ userId, notificationId }: DeleteNotificationCommand): Promise<void> {
    return this.tx.run(async () => {
      const id = NotificationId.parse(notificationId);
      const notification = id ? await this.notifications.findOwned(id, userId) : null;
      if (!notification) throw new NotificationNotFoundException();
      await this.notifications.delete(notification.id);
      this.pusher.changed([userId]);
    });
  }
}
