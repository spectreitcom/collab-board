import { timingSafeEqual } from 'node:crypto';

import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AUTH_COOKIES, CSRF_HEADER } from '@board/contracts';
import type { Request } from 'express';

import { AppConfig } from '../../../config/app-config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * CSRF protection for cookie-authenticated requests (ADR-014):
 * - state-changing requests must echo the `board_csrf` cookie in the `X-CSRF-Token` header (double submit);
 * - a present `Origin` header must match WEB_URL.
 * Requests authenticated only by an `Authorization` header carry no ambient credentials and are exempt.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigin: string;

  constructor(config: AppConfig) {
    this.allowedOrigin = new URL(config.webUrl).origin;
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;

    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const usesCookies = Boolean(
      cookies[AUTH_COOKIES.accessToken] ??
      cookies[AUTH_COOKIES.refreshToken] ??
      cookies[AUTH_COOKIES.csrfToken],
    );
    if (!usesCookies && request.headers.authorization) return true;

    const origin = request.headers.origin;
    if (origin && origin !== this.allowedOrigin) {
      throw new ForbiddenException('Cross-origin request rejected');
    }

    const cookie = cookies[AUTH_COOKIES.csrfToken];
    const header = request.headers[CSRF_HEADER];
    if (!cookie || typeof header !== 'string' || !safeEqual(cookie, header)) {
      throw new ForbiddenException('Missing or invalid CSRF token');
    }
    return true;
  }
}
