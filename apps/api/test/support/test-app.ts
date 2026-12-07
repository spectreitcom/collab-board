import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import type { App } from 'supertest/types';

const API_ROOT = join(__dirname, '..', '..');

/** Same MinIO build as docker-compose.yml (pinned by digest). */
const MINIO_IMAGE =
  'cgr.dev/chainguard/minio:latest@sha256:fdbc0d5b977a24ad86a8525f49c6bec64fe869742f92b9009957e67f80729ae4';
const MINIO_USER = 'test-minio';
const MINIO_PASSWORD = 'test-minio-secret';
export const TEST_BUCKET = 'test-assets';

async function startMinio(): Promise<{ container: StartedTestContainer; endpoint: string }> {
  const container = await new GenericContainer(MINIO_IMAGE)
    .withCommand(['server', '/tmp/data'])
    .withEnvironment({ MINIO_ROOT_USER: MINIO_USER, MINIO_ROOT_PASSWORD: MINIO_PASSWORD })
    .withExposedPorts(9000)
    .withWaitStrategy(Wait.forHttp('/minio/health/live', 9000))
    .start();
  const endpoint = `http://${container.getHost()}:${container.getMappedPort(9000)}`;
  const { S3Client, CreateBucketCommand } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: MINIO_USER, secretAccessKey: MINIO_PASSWORD },
  });
  await client.send(new CreateBucketCommand({ Bucket: TEST_BUCKET }));
  client.destroy();
  return { container, endpoint };
}

export interface TestApp {
  app: INestApplication<App>;
  postgres: StartedPostgreSqlContainer;
  redis: StartedRedisContainer;
  /** Object storage endpoint when started with `{ storage: true }`. */
  storageEndpoint: string | null;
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
export async function startTestApp(
  env: Record<string, string> = {},
  options: { storage?: boolean } = {},
): Promise<TestApp> {
  const [postgres, redis, minio] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new RedisContainer('redis:8-alpine').start(),
    options.storage ? startMinio() : Promise.resolve(null),
  ]);

  Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: process.env.TEST_LOG ?? 'silent',
    DATABASE_URL: postgres.getConnectionUri(),
    REDIS_URL: redis.getConnectionUrl(),
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
    WEB_URL: 'http://localhost',
    RATE_LIMIT_PER_MINUTE: '10000',
    AUTH_RATE_LIMIT_PER_MINUTE: '10000',
    // Tests drive the outbox explicitly through `drainOutbox()`.
    OUTBOX_POLL_INTERVAL_MS: '0',
    ASSET_CLEANUP_INTERVAL_MS: '0',
    // Without MinIO the storage settings are only placeholders (no test file touches storage then).
    S3_INTERNAL_ENDPOINT: minio?.endpoint ?? 'http://127.0.0.1:9',
    S3_PUBLIC_ENDPOINT: minio?.endpoint ?? 'http://127.0.0.1:9',
    S3_ACCESS_KEY: MINIO_USER,
    S3_SECRET_KEY: MINIO_PASSWORD,
    S3_BUCKET: TEST_BUCKET,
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
    storageEndpoint: minio?.endpoint ?? null,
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
      await Promise.all([postgres.stop(), redis.stop(), minio?.container.stop()]);
    },
  };
}
