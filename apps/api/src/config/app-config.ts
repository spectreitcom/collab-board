import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from './env';

/** Typed, read-only access to validated configuration. */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get nodeEnv(): Env['NODE_ENV'] {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.config.get('API_PORT', { infer: true });
  }

  get logLevel(): Env['LOG_LEVEL'] {
    return this.config.get('LOG_LEVEL', { infer: true });
  }

  get databaseUrl(): string {
    return this.config.get('DATABASE_URL', { infer: true });
  }

  get redisUrl(): string {
    return this.config.get('REDIS_URL', { infer: true });
  }

  get webUrl(): string {
    return this.config.get('WEB_URL', { infer: true });
  }

  get jwtAccessSecret(): string {
    return this.config.get('JWT_ACCESS_SECRET', { infer: true });
  }

  get accessTokenTtlMs(): number {
    return this.config.get('ACCESS_TOKEN_TTL', { infer: true });
  }

  get refreshTokenTtlMs(): number {
    return this.config.get('REFRESH_TOKEN_TTL', { infer: true });
  }

  get cookieSecure(): boolean {
    return this.config.get('COOKIE_SECURE', { infer: true }) ?? this.isProduction;
  }

  get rateLimitPerMinute(): number {
    return this.config.get('RATE_LIMIT_PER_MINUTE', { infer: true });
  }

  get authRateLimitPerMinute(): number {
    return this.config.get('AUTH_RATE_LIMIT_PER_MINUTE', { infer: true });
  }

  get outboxPollIntervalMs(): number {
    return this.config.get('OUTBOX_POLL_INTERVAL_MS', { infer: true });
  }
}
