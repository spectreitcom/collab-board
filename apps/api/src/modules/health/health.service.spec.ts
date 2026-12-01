import type { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';
import type { RedisService } from '../../shared/infrastructure/redis/redis.service';
import { HealthService } from './health.service';

function createService(db: () => Promise<unknown>, redis: () => Promise<unknown>) {
  const prisma = { $queryRaw: jest.fn(db) } as unknown as PrismaService;
  const redisService = { client: { ping: jest.fn(redis) } } as unknown as RedisService;
  return new HealthService(prisma, redisService);
}

describe('HealthService', () => {
  it('reports liveness without touching dependencies', () => {
    expect(createService(jest.fn(), jest.fn()).liveness()).toEqual({ status: 'ok' });
  });

  it('is ready when both dependencies answer', async () => {
    const service = createService(
      () => Promise.resolve([{ '?column?': 1 }]),
      () => Promise.resolve('PONG'),
    );
    await expect(service.readiness()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok' },
    });
  });

  it('is not ready when a dependency fails', async () => {
    const service = createService(
      () => Promise.reject(new Error('connection refused')),
      () => Promise.resolve('PONG'),
    );
    await expect(service.readiness()).resolves.toEqual({
      status: 'error',
      checks: { database: 'error', redis: 'ok' },
    });
  });

  it('treats a hanging dependency as failed after the timeout', async () => {
    jest.useFakeTimers();
    try {
      const service = createService(
        () => Promise.resolve([]),
        () => new Promise(() => undefined),
      );
      const result = service.readiness();
      await jest.advanceTimersByTimeAsync(1_000);
      await expect(result).resolves.toMatchObject({ checks: { redis: 'error' } });
    } finally {
      jest.useRealTimers();
    }
  });
});
