import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';

import type { AuthenticatedRequest } from '../../../shared/presentation/http/request-auth';
import type { SessionId } from '../domain';
import {
  FakeAccessTokenService,
  InMemoryRevocationList,
} from '../application/testing/identity.fakes';
import { AccessTokenGuard } from './access-token.guard';

const userId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const token = `at:${userId}:${sessionId}`;

function setup(isPublic = false) {
  const revocations = new InMemoryRevocationList();
  const reflector = { getAllAndOverride: () => isPublic } as unknown as Reflector;
  const guard = new AccessTokenGuard(reflector, new FakeAccessTokenService(60_000), revocations);
  const run = (req: Partial<AuthenticatedRequest>) => {
    const request = { cookies: {}, headers: {}, ...req } as AuthenticatedRequest;
    const context = {
      getType: () => 'http',
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return guard.canActivate(context).then((ok) => ({ ok, request }));
  };
  return { run, revocations };
}

describe('AccessTokenGuard', () => {
  it('authenticates from the session cookie', async () => {
    const { request } = await setup().run({ cookies: { board_at: token } });
    expect(request.auth).toEqual({ userId, sessionId });
  });

  it('authenticates from a Bearer header', async () => {
    const { request } = await setup().run({ headers: { authorization: `Bearer ${token}` } });
    expect(request.auth?.userId).toBe(userId);
  });

  it('rejects protected routes without a valid token', async () => {
    await expect(setup().run({ cookies: { board_at: 'garbage' } })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects tokens of revoked sessions', async () => {
    const t = setup();
    await t.revocations.add(sessionId as SessionId);
    await expect(t.run({ cookies: { board_at: token } })).rejects.toThrow(UnauthorizedException);
  });

  it('lets public routes through and still attaches a valid identity', async () => {
    const anonymous = await setup(true).run({});
    expect(anonymous.ok).toBe(true);
    expect(anonymous.request.auth).toBeUndefined();
    const known = await setup(true).run({ cookies: { board_at: token } });
    expect(known.request.auth?.sessionId).toBe(sessionId);
  });
});
