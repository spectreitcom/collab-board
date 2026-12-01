import { Inject, Injectable } from '@nestjs/common';

import {
  SESSION_REPOSITORY,
  Session,
  SessionId,
  type SessionRepository,
  type User,
} from '../../domain';
import { type AuthResult, toUserView } from '../dto/identity.views';
import {
  ACCESS_TOKEN_SERVICE,
  type AccessTokenService,
  AUTH_SETTINGS,
  type AuthSettings,
  REFRESH_TOKEN_CODEC,
  type RefreshTokenCodec,
} from '../ports';

export interface ClientInfo {
  userAgent: string | null;
  ipAddress: string | null;
}

/** Starts sessions and issues token pairs — shared by registration, login and refresh. */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(ACCESS_TOKEN_SERVICE) private readonly accessTokens: AccessTokenService,
    @Inject(REFRESH_TOKEN_CODEC) private readonly refreshTokens: RefreshTokenCodec,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  async start(user: User, client: ClientInfo, now: Date): Promise<AuthResult> {
    const sessionId = SessionId.generate();
    const refresh = this.refreshTokens.generate(sessionId);
    const session = Session.start({
      id: sessionId,
      userId: user.id,
      refreshTokenHash: refresh.hash,
      userAgent: truncate(client.userAgent, 512),
      ipAddress: truncate(client.ipAddress, 64),
      now,
      ttlMs: this.settings.refreshTokenTtlMs,
    });
    await this.sessions.save(session);
    return this.result(user, session, refresh.token, now);
  }

  async result(user: User, session: Session, refreshToken: string, now: Date): Promise<AuthResult> {
    const access = await this.accessTokens.issue({ userId: user.id, sessionId: session.id }, now);
    return {
      user: toUserView(user),
      sessionId: session.id,
      tokens: {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt,
        refreshToken,
        refreshTokenExpiresAt: session.toSnapshot().expiresAt,
      },
    };
  }
}

function truncate(value: string | null, max: number): string | null {
  return value === null ? null : value.slice(0, max);
}
