import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_COOKIES } from '@board/contracts';

import { IS_PUBLIC } from '../../../shared/presentation/http/public.decorator';
import type { AuthenticatedRequest } from '../../../shared/presentation/http/request-auth';
import {
  ACCESS_TOKEN_SERVICE,
  type AccessTokenService,
  SESSION_REVOCATION_LIST,
  type SessionRevocationList,
} from '../application';

/** Global authentication guard: cookie (browser) or Bearer token (tools), verified signature, session not revoked. */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ACCESS_TOKEN_SERVICE) private readonly tokens: AccessTokenService,
    @Inject(SESSION_REVOCATION_LIST) private readonly revocations: SessionRevocationList,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);

    const token = this.extractToken(request);
    const claims = token ? await this.tokens.verify(token) : null;
    if (claims && !(await this.revocations.has(claims.sessionId))) {
      request.auth = { userId: claims.userId, sessionId: claims.sessionId };
    }

    if (isPublic || request.auth) return true;
    throw new UnauthorizedException('Authentication required');
  }

  private extractToken(request: AuthenticatedRequest): string | null {
    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const fromCookie = cookies[AUTH_COOKIES.accessToken];
    if (fromCookie) return fromCookie;
    const header = request.headers.authorization;
    return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;
  }
}
