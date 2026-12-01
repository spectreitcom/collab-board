import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

import { type Password, PasswordHash } from '../../domain';
import type { PasswordHasher } from '../../application/ports';

/** OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane). */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  private dummyHash: Promise<string> | undefined;

  async hash(password: Password): Promise<PasswordHash> {
    return PasswordHash.fromHashed(await argon2.hash(password.value, OPTIONS));
  }

  async verify(hash: PasswordHash, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash.value, plain);
    } catch {
      return false;
    }
  }

  async verifyAgainstDummy(plain: string): Promise<void> {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing', OPTIONS);
    await argon2.verify(await this.dummyHash, plain).catch(() => false);
  }
}
