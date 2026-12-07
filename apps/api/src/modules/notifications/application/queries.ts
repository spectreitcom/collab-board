import type { NotificationList } from '@board/contracts';
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { NOTIFICATION_READ_MODEL, type NotificationReadModel } from '../domain';

/** Parsed `NotificationListQuerySchema` output (the controller validates and coerces the raw query string). */
export interface NotificationListInput {
  cursor?: string;
  limit: number;
  unreadOnly?: boolean;
}

export class GetUserNotificationsQuery {
  constructor(
    readonly userId: string,
    readonly query: NotificationListInput,
  ) {}
}

@QueryHandler(GetUserNotificationsQuery)
export class GetUserNotificationsHandler implements IQueryHandler<
  GetUserNotificationsQuery,
  NotificationList
> {
  constructor(@Inject(NOTIFICATION_READ_MODEL) private readonly readModel: NotificationReadModel) {}

  execute({ userId, query }: GetUserNotificationsQuery): Promise<NotificationList> {
    return this.readModel.list(userId, {
      cursor: query.cursor,
      limit: query.limit,
      unreadOnly: query.unreadOnly ?? false,
    });
  }
}

export class GetUnreadNotificationsCountQuery {
  constructor(readonly userId: string) {}
}

@QueryHandler(GetUnreadNotificationsCountQuery)
export class GetUnreadNotificationsCountHandler implements IQueryHandler<
  GetUnreadNotificationsCountQuery,
  number
> {
  constructor(@Inject(NOTIFICATION_READ_MODEL) private readonly readModel: NotificationReadModel) {}

  execute({ userId }: GetUnreadNotificationsCountQuery): Promise<number> {
    return this.readModel.unreadCount(userId);
  }
}
