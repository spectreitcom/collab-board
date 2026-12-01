import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { AppConfig } from '../../../../config/app-config';
import { SessionId, UserId } from '../../domain';
import {
  type AccessTokenClaims,
  type AccessTokenService,
  AUTH_SETTINGS,
  type AuthSettings,
  type IssuedToken,
} from '../../application/ports';

const ISSUER = 'board-api';
const AUDIENCE = 'board';

interface Payload {
  sub: string;
  sid: string;
}

@Injectable()
export class JwtAccessTokenService implements AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  async issue(claims: AccessTokenClaims, now: Date): Promise<IssuedToken> {
    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + Math.floor(this.settings.accessTokenTtlMs / 1000);
    const token = await this.jwt.signAsync(
      { sub: claims.userId, sid: claims.sessionId, iat, exp },
      {
        secret: this.config.jwtAccessSecret,
        algorithm: 'HS256',
        issuer: ISSUER,
        audience: AUDIENCE,
      },
    );
    return { token, expiresAt: new Date(exp * 1000) };
  }

  async verify(token: string): Promise<AccessTokenClaims | null> {
    try {
      const payload = await this.jwt.verifyAsync<Payload>(token, {
        secret: this.config.jwtAccessSecret,
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      const userId = UserId.parse(payload.sub);
      const sessionId = SessionId.parse(payload.sid);
      return userId && sessionId ? { userId, sessionId } : null;
    } catch {
      return null;
    }
  }
}
