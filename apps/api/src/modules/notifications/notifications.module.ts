import { Module } from '@nestjs/common';

import { CollaborationModule } from '../collaboration/collaboration.module';
import {
  CreateNotificationHandler,
  DeleteNotificationHandler,
  GetUnreadNotificationsCountHandler,
  GetUserNotificationsHandler,
  MarkAllNotificationsAsReadHandler,
  MarkNotificationAsReadHandler,
  NotificationPusher,
} from './application';
import { NOTIFICATION_READ_MODEL, NOTIFICATION_REPOSITORY } from './domain';
import { PrismaNotificationReadModel } from './infrastructure/prisma-notification.read-model';
import { PrismaNotificationRepository } from './infrastructure/prisma-notification.repository';
import { NotificationsController } from './presentation/notifications.controller';

/** Notifications bounded context (spec section 17): per-user in-app notifications, pushed over the user channel. */
@Module({
  imports: [CollaborationModule],
  controllers: [NotificationsController],
  providers: [
    { provide: NOTIFICATION_REPOSITORY, useClass: PrismaNotificationRepository },
    { provide: NOTIFICATION_READ_MODEL, useClass: PrismaNotificationReadModel },
    NotificationPusher,
    CreateNotificationHandler,
    MarkNotificationAsReadHandler,
    MarkAllNotificationsAsReadHandler,
    DeleteNotificationHandler,
    GetUserNotificationsHandler,
    GetUnreadNotificationsCountHandler,
  ],
})
export class NotificationsModule {}
