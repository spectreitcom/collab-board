import { Module } from '@nestjs/common';

import { BoardsModule } from '../boards/boards.module';
import { CollaborationModule } from '../collaboration/collaboration.module';
import { IdentityModule } from '../identity/identity.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  CreateNotificationHandler,
  DeleteNotificationHandler,
  GetUnreadNotificationsCountHandler,
  GetUserNotificationsHandler,
  MarkAllNotificationsAsReadHandler,
  MarkNotificationAsReadHandler,
  NotificationPusher,
} from './application';
import {
  InvitationNotifier,
  NotifyBoardInvited,
  NotifyWorkspaceInvited,
  ResolveInvitationNotifications,
} from './application/consumers/invitation-notifications';
import { NotifyBoardPermissionChanged } from './application/consumers/permission-notifications';
import { NOTIFICATION_READ_MODEL, NOTIFICATION_REPOSITORY } from './domain';
import { PrismaNotificationReadModel } from './infrastructure/prisma-notification.read-model';
import { PrismaNotificationRepository } from './infrastructure/prisma-notification.repository';
import { NotificationsController } from './presentation/notifications.controller';

/** Notifications bounded context (spec section 17): per-user in-app notifications, pushed over the user channel. */
@Module({
  imports: [CollaborationModule, BoardsModule, WorkspacesModule, IdentityModule],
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
    InvitationNotifier,
    NotifyWorkspaceInvited,
    NotifyBoardInvited,
    ResolveInvitationNotifications,
    NotifyBoardPermissionChanged,
  ],
})
export class NotificationsModule {}
