import { Inject, Injectable } from '@nestjs/common';

import {
  type AuthenticatedSession,
  CLOCK,
  type Clock,
  type SessionAuthenticator,
} from '../../../shared/application';
import { SESSION_REPOSITORY, SessionId, type SessionRepository } from '../domain';
import {
  ACCESS_TOKEN_SERVICE,
  type AccessTokenService,
  SESSION_REVOCATION_LIST,
  type SessionRevocationList,
} from './ports';

/** Published to other modules (WebSocket handshake, long-lived connections). Same checks as `AccessTokenGuard`. */
@Injectable()
export class TokenSessionAuthenticator implements SessionAuthenticator {
  constructor(
    @Inject(ACCESS_TOKEN_SERVICE) private readonly tokens: AccessTokenService,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async authenticate(accessToken: string): Promise<AuthenticatedSession | null> {
    const claims = await this.tokens.verify(accessToken);
    if (!claims || (await this.revocations.has(claims.sessionId))) return null;
    return { userId: claims.userId, sessionId: claims.sessionId };
  }

  /** Connections outlive access tokens, so the session itself is checked (revoked, expired). */
  async isActive(rawSessionId: string): Promise<boolean> {
    const sessionId = SessionId.parse(rawSessionId);
    if (!sessionId || (await this.revocations.has(sessionId))) return false;
    const session = await this.sessions.findById(sessionId);
    return session?.isActive(this.clock.now()) ?? false;
  }
}
