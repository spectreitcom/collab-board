import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../../shared/application';
import { SESSION_REPOSITORY, SessionId, type SessionRepository } from '../../domain';
import {
  REFRESH_TOKEN_CODEC,
  type RefreshTokenCodec,
  SESSION_REVOCATION_LIST,
  type SessionRevocationList,
} from '../ports';

export class LogoutUserCommand {
  constructor(
    /** From a valid access token, if the request had one. */
    readonly sessionId: string | null,
    /** Fallback when the access token has already expired. */
    readonly refreshToken: string | null,
  ) {}
}

/** Idempotent: logging out of an unknown or already revoked session succeeds silently. */
@CommandHandler(LogoutUserCommand)
export class LogoutUserHandler implements ICommandHandler<LogoutUserCommand, void> {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(REFRESH_TOKEN_CODEC) private readonly codec: RefreshTokenCodec,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: LogoutUserCommand): Promise<void> {
    const fromRefresh = command.refreshToken ? this.codec.parse(command.refreshToken) : null;
    const sessionId =
      (command.sessionId ? SessionId.parse(command.sessionId) : null) ?? fromRefresh?.sessionId;
    if (!sessionId) return;

    const session = await this.sessions.findById(sessionId);
    if (!session) return;

    // A refresh token alone must match the session it names (no logging out other people's sessions).
    if (
      !command.sessionId &&
      fromRefresh &&
      session.toSnapshot().refreshTokenHash !== fromRefresh.hash
    ) {
      return;
    }

    session.revoke('LOGOUT', this.clock.now());
    await this.sessions.save(session);
    await this.revocations.add(session.id);
    this.events.publishAll(session.pullDomainEvents());
  }
}
