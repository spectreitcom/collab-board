import { ApiError } from '@board/api-client';
import { describe, expect, it } from 'vitest';

import { authErrorMessage } from './errors';

describe('authErrorMessage', () => {
  it('maps known reasons and codes', () => {
    expect(
      authErrorMessage(
        new ApiError(401, 'UNAUTHENTICATED', 'x', [], undefined, 'INVALID_CREDENTIALS'),
      ),
    ).toBe('Invalid email or password.');
    expect(authErrorMessage(new ApiError(429, 'RATE_LIMITED', 'x'))).toMatch(/Too many attempts/);
  });

  it('hides server errors', () => {
    expect(authErrorMessage(new ApiError(500, 'INTERNAL_ERROR', 'stack trace'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(authErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
  });
});
