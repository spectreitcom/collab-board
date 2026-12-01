import { Injectable } from '@nestjs/common';
import type { HealthCheckResponse } from '@board/contracts';

import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';
import { RedisService } from '../../shared/infrastructure/redis/redis.service';

const CHECK_TIMEOUT_MS = 1_000;

async function probe(check: () => Promise<unknown>): Promise<'ok' | 'error'> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([check(), timeout]);
    return 'ok';
  } catch {
    return 'error';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Liveness: the process is up. Readiness: required dependencies answer within a timeout.
 * A simple supporting module — no domain layer needed (spec section 5.2).
 */
@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  liveness(): HealthCheckResponse {
    return { status: 'ok' };
  }

  async readiness(): Promise<HealthCheckResponse> {
    const [database, redis] = await Promise.all([
      probe(() => this.prisma.$queryRaw`SELECT 1`),
      probe(() => this.redis.client.ping()),
    ]);
    const status = database === 'ok' && redis === 'ok' ? 'ok' : 'error';
    return { status, checks: { database, redis } };
  }
}
