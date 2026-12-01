import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../../shared/application';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
  USER_REPOSITORY,
  type UserId,
  UserNotFoundException,
  type UserRepository,
} from '../../domain';
import { type SessionView, toSessionView, toUserView, type UserView } from '../dto/identity.views';

export class GetCurrentUserQuery {
  constructor(readonly userId: UserId) {}
}

@QueryHandler(GetCurrentUserQuery)
export class GetCurrentUserHandler implements IQueryHandler<GetCurrentUserQuery, UserView> {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  async execute(query: GetCurrentUserQuery): Promise<UserView> {
    const user = await this.users.findById(query.userId);
    if (!user) throw new UserNotFoundException();
    return toUserView(user);
  }
}

export class GetUserSessionsQuery {
  constructor(
    readonly userId: UserId,
    readonly currentSessionId: string,
  ) {}
}

@QueryHandler(GetUserSessionsQuery)
export class GetUserSessionsHandler implements IQueryHandler<GetUserSessionsQuery, SessionView[]> {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(query: GetUserSessionsQuery): Promise<SessionView[]> {
    const sessions = await this.sessions.findActiveByUserId(query.userId, this.clock.now());
    return sessions.map((session) => toSessionView(session, query.currentSessionId));
  }
}
