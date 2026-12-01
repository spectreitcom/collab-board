import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../../shared/application';
import {
  InvalidRefreshTokenException,
  RefreshTokenAlreadyRotatedException,
  SESSION_REPOSITORY,
  type SessionRepository,
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain';
import type { AuthResult } from '../dto/identity.views';
import {
  AUTH_SETTINGS,
  type AuthSettings,
  REFRESH_TOKEN_CODEC,
  type RefreshTokenCodec,
  SESSION_REVOCATION_LIST,
  type SessionRevocationList,
} from '../ports';
import { SessionIssuer } from '../services/session-issuer';

export class RefreshSessionCommand {
  constructor(readonly refreshToken: string) {}
}

/** Refresh token rotation with reuse detection (spec section 7, ADR-014). */
@CommandHandler(RefreshSessionCommand)
export class RefreshSessionHandler implements ICommandHandler<RefreshSessionCommand, AuthResult> {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(REFRESH_TOKEN_CODEC) private readonly codec: RefreshTokenCodec,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly issuer: SessionIssuer,
    private readonly events: EventBus,
  ) {}

  async execute(command: RefreshSessionCommand): Promise<AuthResult> {
    const presented = this.codec.parse(command.refreshToken);
    if (!presented) throw new InvalidRefreshTokenException();

    const now = this.clock.now();
    const next = this.codec.generate(presented.sessionId);

    const outcome = await this.tx.run(async () => {
      const session = await this.sessions.findById(presented.sessionId);
      if (!session || !session.isActive(now)) return { kind: 'invalid' as const };

      const result = session.rotate({
        presentedHash: presented.hash,
        nextHash: next.hash,
        now,
        graceMs: this.settings.refreshGraceMs,
      });
      if (result !== 'concurrent') await this.sessions.save(session);
      return { kind: result, session };
    });

    switch (outcome.kind) {
      case 'invalid':
        throw new InvalidRefreshTokenException();
      case 'concurrent':
        throw new RefreshTokenAlreadyRotatedException();
      case 'reuse-detected':
        await this.revocations.add(outcome.session.id);
        this.events.publishAll(outcome.session.pullDomainEvents());
        throw new InvalidRefreshTokenException();
      case 'rotated': {
        const user = await this.users.findById(outcome.session.userId);
        if (!user) throw new InvalidRefreshTokenException();
        return this.issuer.result(user, outcome.session, next.token, now);
      }
    }
  }
}
