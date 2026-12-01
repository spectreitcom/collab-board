import { Inject, Injectable } from '@nestjs/common';

import { RedisService } from '../../../../shared/infrastructure/redis/redis.service';
import type { SessionId } from '../../domain';
import {
  AUTH_SETTINGS,
  type AuthSettings,
  type SessionRevocationList,
} from '../../application/ports';

const key = (sessionId: string) => `auth:revoked-session:${sessionId}`;

/**
 * Deny-list of revoked sessions. Entries live as long as an access token can, so a revoked session's
 * tokens stop working immediately instead of at expiry. The authoritative state stays in PostgreSQL.
 */
@Injectable()
export class RedisSessionRevocationList implements SessionRevocationList {
  constructor(
    private readonly redis: RedisService,
    @Inject(AUTH_SETTINGS) private readonly settings: AuthSettings,
  ) {}

  async add(sessionId: SessionId): Promise<void> {
    await this.redis.client.set(key(sessionId), '1', 'PX', this.settings.accessTokenTtlMs);
  }

  async has(sessionId: SessionId): Promise<boolean> {
    return (await this.redis.client.exists(key(sessionId))) === 1;
  }
}
