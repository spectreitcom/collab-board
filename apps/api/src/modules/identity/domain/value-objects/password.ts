import { WeakPasswordException } from '../exceptions/identity.exceptions';

export const PASSWORD_POLICY = { minLength: 8, maxLength: 128 } as const;

/**
 * A plain-text password that satisfies the password policy. Exists only in memory during
 * registration or password change and is hashed immediately; never persisted or logged.
 */
export class Password {
  private constructor(readonly value: string) {}

  static create(raw: string): Password {
    if (raw.length < PASSWORD_POLICY.minLength || raw.length > PASSWORD_POLICY.maxLength) {
      throw new WeakPasswordException(
        `Password must be ${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters long`,
      );
    }
    return new Password(raw);
  }

  toJSON(): string {
    return '[REDACTED]';
  }
}

/** Opaque Argon2id hash produced by the PasswordHasher port. */
export class PasswordHash {
  private constructor(readonly value: string) {}

  static fromHashed(value: string): PasswordHash {
    if (value.length === 0) throw new Error('PasswordHash cannot be empty');
    return new PasswordHash(value);
  }

  toJSON(): string {
    return '[REDACTED]';
  }
}
