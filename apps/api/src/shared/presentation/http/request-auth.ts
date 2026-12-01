import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** Identity of the caller, derived only from a verified access token — never from client input. */
export interface RequestAuth {
  userId: string;
  sessionId: string;
}

export type AuthenticatedRequest = Request & { auth?: RequestAuth };

/** Injects the authenticated caller. Only valid on routes protected by the global auth guard. */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): RequestAuth => {
    const auth = ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
    if (!auth) throw new Error('CurrentAuth used on a route without authentication');
    return auth;
  },
);
