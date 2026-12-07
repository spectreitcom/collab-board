import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiCookieAuth, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  type NotificationList,
  NotificationListQuerySchema,
  type UnreadNotificationsCount,
} from '@board/contracts';
import type { z } from 'zod';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import { ZodValidationPipe } from '../../../shared/presentation/http/zod-validation.pipe';
import {
  DeleteNotificationCommand,
  GetUnreadNotificationsCountQuery,
  GetUserNotificationsQuery,
  MarkAllNotificationsAsReadCommand,
  MarkNotificationAsReadCommand,
} from '../application';

type ListQuery = z.output<typeof NotificationListQuerySchema>;

@ApiTags('notifications')
@ApiCookieAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'Notifications of the current user, newest first.' })
  list(
    @CurrentAuth() auth: RequestAuth,
    @Query(new ZodValidationPipe(NotificationListQuerySchema)) query: ListQuery,
  ): Promise<NotificationList> {
    return this.queries.execute(new GetUserNotificationsQuery(auth.userId, query));
  }

  @Get('unread-count')
  @ApiOkResponse({ description: 'Number of unread notifications.' })
  async unreadCount(@CurrentAuth() auth: RequestAuth): Promise<UnreadNotificationsCount> {
    const count = await this.queries.execute<GetUnreadNotificationsCountQuery, number>(
      new GetUnreadNotificationsCountQuery(auth.userId),
    );
    return { count };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'All notifications marked as read.' })
  async readAll(@CurrentAuth() auth: RequestAuth): Promise<void> {
    await this.commands.execute(new MarkAllNotificationsAsReadCommand(auth.userId));
  }

  @Patch(':notificationId/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Notification marked as read.' })
  async markRead(
    @CurrentAuth() auth: RequestAuth,
    @Param('notificationId') notificationId: string,
  ): Promise<void> {
    await this.commands.execute(new MarkNotificationAsReadCommand(auth.userId, notificationId));
  }

  @Delete(':notificationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Notification deleted.' })
  async remove(
    @CurrentAuth() auth: RequestAuth,
    @Param('notificationId') notificationId: string,
  ): Promise<void> {
    await this.commands.execute(new DeleteNotificationCommand(auth.userId, notificationId));
  }
}
