import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { App } from 'supertest/types';

const API_ROOT = join(__dirname, '..', '..');

export interface TestApp {
  app: INestApplication<App>;
  postgres: StartedPostgreSqlContainer;
  redis: StartedRedisContainer;
  /** Processes every due outbox event now; returns how many were handled. */
  drainOutbox(): Promise<number>;
  /** Runs a SQL query in the test database and returns tab-separated rows. */
  sql(query: string): Promise<string[]>;
  stop(): Promise<void>;
}

/**
 * Real PostgreSQL + Redis (Testcontainers), migrations applied with the Prisma CLI, and the application
 * configured exactly like `main.ts`. Each Jest test file gets its own module registry, so `env` overrides
 * (e.g. rate limits) apply per file.
 */
export async function startTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new RedisContainer('redis:8-alpine').start(),
  ]);

  Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: postgres.getConnectionUri(),
    REDIS_URL: redis.getConnectionUrl(),
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
    WEB_URL: 'http://localhost',
    RATE_LIMIT_PER_MINUTE: '10000',
    AUTH_RATE_LIMIT_PER_MINUTE: '10000',
    // Tests drive the outbox explicitly through `drainOutbox()`.
    OUTBOX_POLL_INTERVAL_MS: '0',
    ...env,
  });

  execFileSync(join(API_ROOT, 'node_modules', '.bin', 'prisma'), ['migrate', 'deploy'], {
    cwd: API_ROOT,
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: 'true' },
    stdio: 'pipe',
  });

  // Loaded only after the env is set: ConfigModule validates the environment when AppModule is evaluated.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { AppModule } = require('../../src/app.module') as typeof import('../../src/app.module');
  const { configureApp } =
    require('../../src/shared/presentation/http/configure-app') as typeof import('../../src/shared/presentation/http/configure-app');
  const { OutboxProcessor } =
    require('../../src/shared/infrastructure/outbox/outbox-processor') as typeof import('../../src/shared/infrastructure/outbox/outbox-processor');
  /* eslint-enable @typescript-eslint/no-require-imports */

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  return {
    app,
    postgres,
    redis,
    drainOutbox: () => app.get(OutboxProcessor).drain(),
    async sql(query: string) {
      const result = await postgres.exec([
        'psql',
        '-U',
        postgres.getUsername(),
        '-d',
        postgres.getDatabase(),
        '-tA',
        '-F',
        '\t',
        '-c',
        query,
      ]);
      return result.output.split('\n').filter((line) => line.length > 0);
    },
    async stop() {
      await app.close();
      await Promise.all([postgres.stop(), redis.stop()]);
    },
  };
}
