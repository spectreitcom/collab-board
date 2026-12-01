import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import type { IntegrationEvent, Outbox } from '../../application';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionManager } from '../prisma/prisma-transaction-manager';
import { RequestContext } from '../request-context/request-context';

/** Writes events to `outbox_events` through the active transaction. */
@Injectable()
export class PrismaOutbox implements Outbox {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async enqueue(events: readonly IntegrationEvent[]): Promise<void> {
    if (events.length === 0) return;
    if (!this.tx.inTransaction) {
      throw new Error('Outbox.enqueue must run inside TransactionManager.run');
    }
    const { correlationId, causationId } = RequestContext.current();
    const now = new Date();
    await this.tx.executor.outboxEvent.createMany({
      data: events.map((event) => ({
        id: randomUUID(),
        eventType: event.type,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: event.payload as Prisma.InputJsonValue,
        metadata: { correlationId, causationId, occurredAt: now.toISOString() },
        nextRetryAt: now,
        createdAt: now,
      })),
    });
  }
}
