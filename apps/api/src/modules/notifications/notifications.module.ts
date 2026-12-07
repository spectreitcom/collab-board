import { Module } from '@nestjs/common';

import { NOTIFICATION_INBOX, USER_CHANNEL } from '../../shared/application';
import { BoardsModule } from '../boards/boards.module';
import { IdentityModule } from '../identity/identity.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  CreateNotificationHandler,
  DeleteNotificationHandler,
  GetUnreadNotificationsCountHandler,
  GetUserNotificationsHandler,
  MarkAllNotificationsAsReadHandler,
  MarkNotificationAsReadHandler,
  NotificationInboxService,
  NotificationPusher,
} from './application';
import { NotifyComments } from './application/consumers/comment-notifications';
import {
  InvitationNotifier,
  NotifyBoardInvited,
  NotifyWorkspaceInvited,
  ResolveInvitationNotifications,
} from './application/consumers/invitation-notifications';
import { NotifyBoardPermissionChanged } from './application/consumers/permission-notifications';
import { NOTIFICATION_READ_MODEL, NOTIFICATION_REPOSITORY } from './domain';
import { SocketIoUserChannel } from './infrastructure/socket-io.user-channel';
import { PrismaNotificationReadModel } from './infrastructure/prisma-notification.read-model';
import { PrismaNotificationRepository } from './infrastructure/prisma-notification.repository';
import { DisconnectRevokedSessions } from './presentation/disconnect-revoked-sessions.handler';
import { NotificationsGateway } from './presentation/notifications.gateway';
import { NotificationsController } from './presentation/notifications.controller';

/** Notifications bounded context (spec section 17): per-user in-app notifications, pushed over the user channel. */
@Module({
  imports: [BoardsModule, WorkspacesModule, IdentityModule],
  controllers: [NotificationsController],
  providers: [
    { provide: NOTIFICATION_REPOSITORY, useClass: PrismaNotificationRepository },
    { provide: NOTIFICATION_READ_MODEL, useClass: PrismaNotificationReadModel },
    SocketIoUserChannel,
    { provide: USER_CHANNEL, useExisting: SocketIoUserChannel },
    NotificationsGateway,
    DisconnectRevokedSessions,
    NotificationPusher,
    NotificationInboxService,
    { provide: NOTIFICATION_INBOX, useExisting: NotificationInboxService },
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
    NotifyComments,
  ],
  exports: [USER_CHANNEL, NOTIFICATION_INBOX],
})
export class NotificationsModule {}
