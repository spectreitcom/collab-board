import { type ExecutionContext, SetMetadata } from '@nestjs/common';

export const AUTH_RATE_LIMIT = 'rate-limit:auth';

/** Applies the strict `auth` throttler (per-IP limit on credential endpoints) in addition to the default one. */
export const AuthRateLimit = () => SetMetadata(AUTH_RATE_LIMIT, true);

export function isAuthRateLimited(context: ExecutionContext): boolean {
  return Reflect.getMetadata(AUTH_RATE_LIMIT, context.getHandler()) === true;
}
