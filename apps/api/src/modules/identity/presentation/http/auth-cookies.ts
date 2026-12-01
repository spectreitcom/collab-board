import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { AUTH_COOKIES } from '@board/contracts';
import type { CookieOptions, Request, Response } from 'express';

import { AppConfig } from '../../../../config/app-config';
import type { AuthTokens } from '../../application';

/** Sets and clears the session cookies described in ADR-014. */
@Injectable()
export class AuthCookies {
  constructor(private readonly config: AppConfig) {}

  private base(httpOnly: boolean): CookieOptions {
    return { httpOnly, secure: this.config.cookieSecure, sameSite: 'lax', path: '/' };
  }

  setSession(res: Response, tokens: AuthTokens): void {
    res.cookie(AUTH_COOKIES.accessToken, tokens.accessToken, {
      ...this.base(true),
      expires: tokens.accessTokenExpiresAt,
    });
    res.cookie(AUTH_COOKIES.refreshToken, tokens.refreshToken, {
      ...this.base(true),
      expires: tokens.refreshTokenExpiresAt,
    });
  }

  clearSession(res: Response): void {
    res.clearCookie(AUTH_COOKIES.accessToken, this.base(true));
    res.clearCookie(AUTH_COOKIES.refreshToken, this.base(true));
  }

  /** Returns the existing CSRF token or issues a new one (readable by the frontend). */
  ensureCsrf(req: Request, res: Response): string {
    const existing = (req.cookies as Record<string, string | undefined>)[AUTH_COOKIES.csrfToken];
    if (existing) return existing;
    const token = randomBytes(32).toString('base64url');
    res.cookie(AUTH_COOKIES.csrfToken, token, {
      ...this.base(false),
      maxAge: this.config.refreshTokenTtlMs,
    });
    return token;
  }

  refreshTokenFrom(req: Request): string | null {
    return (req.cookies as Record<string, string | undefined>)[AUTH_COOKIES.refreshToken] ?? null;
  }
}
