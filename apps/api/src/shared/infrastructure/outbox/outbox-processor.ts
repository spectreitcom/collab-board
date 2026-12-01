import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { AppConfig } from '../../../config/app-config';
import type { DeliveredEvent, OutboxEventHandler, OutboxHandlerRegistry } from '../../application';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTransactionManager } from '../prisma/prisma-transaction-manager';
import { RequestContext } from '../request-context/request-context';
import { OUTBOX_RETRY, retryDelayMs } from './backoff';

interface ClaimedRow {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  metadata: {
    correlationId?: string | null;
    causationId?: string | null;
    occurredAt?: string;
  } | null;
  attempts: number;
}

/**
 * Background outbox processor. Each event is claimed with `FOR UPDATE SKIP LOCKED` (safe with several API instances)
 * and handled in its own transaction together with the status update, so handler database effects and
 * "processed" commit atomically. Failures are retried with exponential backoff, then marked FAILED for inspection.
 */
@Injectable()
export class OutboxProcessor
  implements OutboxHandlerRegistry, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxProcessor.name);
  private readonly handlers = new Map<string, OutboxEventHandler[]>();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tx: PrismaTransactionManager,
    private readonly config: AppConfig,
  ) {}

  register(handler: OutboxEventHandler): void {
    const list = this.handlers.get(handler.eventType) ?? [];
    list.push(handler);
    this.handlers.set(handler.eventType, list);
  }

  onApplicationBootstrap(): void {
    if (this.config.outboxPollIntervalMs <= 0) return;
    this.timer = setInterval(() => void this.tick(), this.config.outboxPollIntervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Processes everything that is due. Exposed for tests; the interval calls it in production. */
  async drain(): Promise<number> {
    let processed = 0;
    while (!this.stopped) {
      const handled = await this.processNext();
      if (!handled) break;
      processed += 1;
    }
    return processed;
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = this.drain()
      .then(() => undefined)
      .catch((error: unknown) => this.logger.error({ err: error }, 'Outbox processing failed'))
      .finally(() => {
        this.running = null;
      });
    await this.running;
  }

  /** Returns false when nothing is due. */
  private async processNext(): Promise<boolean> {
    let claimed: ClaimedRow | undefined;
    try {
      return await this.tx.run(async () => {
        const rows = await this.tx.executor.$queryRaw<ClaimedRow[]>`
          SELECT id, event_type, aggregate_type, aggregate_id, payload, metadata, attempts
          FROM outbox_events
          WHERE status = 'PENDING' AND next_retry_at <= now()
          ORDER BY created_at
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        claimed = rows[0];
        if (!claimed) return false;

        const event = toDelivered(claimed);
        await RequestContext.run(
          { correlationId: event.correlationId, causationId: event.id },
          async () => {
            for (const handler of this.handlers.get(event.type) ?? []) await handler.handle(event);
          },
        );
        await this.tx.executor.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: 'PROCESSED',
            processedAt: new Date(),
            attempts: { increment: 1 },
            lastError: null,
          },
        });
        return true;
      });
    } catch (error) {
      if (!claimed) throw error;
      await this.recordFailure(claimed, error);
      return true;
    }
  }

  private async recordFailure(row: ClaimedRow, error: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    const failed = attempts >= OUTBOX_RETRY.maxAttempts;
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      { eventId: row.id, eventType: row.event_type, attempts, failed, err: error },
      failed ? 'Outbox event failed permanently' : 'Outbox event failed; will retry',
    );
    await this.prisma.outboxEvent.update({
      where: { id: row.id },
      data: {
        attempts,
        status: failed ? 'FAILED' : 'PENDING',
        nextRetryAt: new Date(Date.now() + retryDelayMs(attempts)),
        lastError: message.slice(0, 2_000),
      },
    });
  }
}

function toDelivered(row: ClaimedRow): DeliveredEvent {
  return {
    id: row.id,
    type: row.event_type,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    payload: row.payload,
    occurredAt: row.metadata?.occurredAt ?? new Date().toISOString(),
    correlationId: row.metadata?.correlationId ?? null,
    causationId: row.metadata?.causationId ?? null,
  };
}
