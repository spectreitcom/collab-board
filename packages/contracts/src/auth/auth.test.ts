import { describe, expect, it } from 'vitest';

import {
  ChangePasswordRequestSchema,
  LoginRequestSchema,
  PASSWORD_MIN_LENGTH,
  RegisterRequestSchema,
  UpdateProfileRequestSchema,
} from '../index.js';

const valid = { email: 'ada@example.com', password: 'correct horse', displayName: 'Ada' };

describe('RegisterRequestSchema', () => {
  it('accepts a valid registration', () => {
    expect(RegisterRequestSchema.parse(valid)).toEqual(valid);
  });

  it('rejects invalid email, short password and blank display name', () => {
    const result = RegisterRequestSchema.safeParse({
      email: 'nope',
      password: 'x'.repeat(PASSWORD_MIN_LENGTH - 1),
      displayName: '   ',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      'displayName',
      'email',
      'password',
    ]);
  });

  it('trims the display name', () => {
    expect(RegisterRequestSchema.parse({ ...valid, displayName: '  Ada  ' }).displayName).toBe(
      'Ada',
    );
  });
});

describe('other auth requests', () => {
  it('login only requires a non-empty password', () => {
    expect(LoginRequestSchema.safeParse({ email: valid.email, password: 'x' }).success).toBe(true);
  });

  it('change password enforces the policy on the new password only', () => {
    expect(
      ChangePasswordRequestSchema.safeParse({ currentPassword: 'x', newPassword: 'short' }).success,
    ).toBe(false);
  });

  it('profile update requires a display name', () => {
    expect(UpdateProfileRequestSchema.safeParse({ displayName: '' }).success).toBe(false);
  });
});
