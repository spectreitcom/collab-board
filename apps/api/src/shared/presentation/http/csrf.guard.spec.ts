import { type ExecutionContext, ForbiddenException } from '@nestjs/common';

import type { AppConfig } from '../../../config/app-config';
import { CsrfGuard } from './csrf.guard';

const guard = new CsrfGuard({ webUrl: 'https://board.example.com' } as AppConfig);

function ctx(req: {
  method: string;
  cookies?: Record<string, string>;
  headers?: Record<string, string>;
}) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ cookies: {}, headers: {}, ...req }) }),
  } as unknown as ExecutionContext;
}

describe('CsrfGuard', () => {
  it('allows safe methods', () => {
    expect(guard.canActivate(ctx({ method: 'GET' }))).toBe(true);
  });

  it('accepts a matching double-submit token', () => {
    expect(
      guard.canActivate(
        ctx({ method: 'POST', cookies: { board_csrf: 'abc' }, headers: { 'x-csrf-token': 'abc' } }),
      ),
    ).toBe(true);
  });

  it.each([
    ['missing header', { cookies: { board_csrf: 'abc' }, headers: {} }],
    ['missing cookie', { cookies: {}, headers: { 'x-csrf-token': 'abc' } }],
    ['mismatch', { cookies: { board_csrf: 'abc' }, headers: { 'x-csrf-token': 'abd' } }],
  ])('rejects %s', (_, req) => {
    expect(() => guard.canActivate(ctx({ method: 'POST', ...req }))).toThrow(ForbiddenException);
  });

  it('rejects a foreign Origin even with a valid token', () => {
    expect(() =>
      guard.canActivate(
        ctx({
          method: 'DELETE',
          cookies: { board_csrf: 'abc' },
          headers: { 'x-csrf-token': 'abc', origin: 'https://evil.example' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('exempts header-authenticated requests without cookies', () => {
    expect(
      guard.canActivate(ctx({ method: 'PATCH', headers: { authorization: 'Bearer t' } })),
    ).toBe(true);
  });

  it('does not exempt Bearer requests that also carry session cookies', () => {
    expect(() =>
      guard.canActivate(
        ctx({
          method: 'PATCH',
          cookies: { board_at: 'x' },
          headers: { authorization: 'Bearer t' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
