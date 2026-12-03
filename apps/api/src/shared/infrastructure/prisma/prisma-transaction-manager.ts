import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable, Logger } from '@nestjs/common';

import type { TransactionManager, TransactionOptions } from '../../application';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from './prisma.service';

export type PrismaExecutor = PrismaService | Prisma.TransactionClient;

type Callback = () => void | Promise<void>;

interface ActiveTransaction {
  client: Prisma.TransactionClient;
  afterCommit: Callback[];
}

/**
 * Runs work inside a Prisma interactive transaction and exposes the transaction client through
 * AsyncLocalStorage, so repositories transparently join it via `executor`.
 * Nested `run` calls reuse the outer transaction; `afterCommit` callbacks run after the outermost one commits.
 */
@Injectable()
export class PrismaTransactionManager implements TransactionManager {
  private readonly logger = new Logger(PrismaTransactionManager.name);
  private readonly storage = new AsyncLocalStorage<ActiveTransaction>();

  constructor(private readonly prisma: PrismaService) {}

  /** The active transaction client, or the root client outside a transaction. */
  get executor(): PrismaExecutor {
    return this.storage.getStore()?.client ?? this.prisma;
  }

  get inTransaction(): boolean {
    return this.storage.getStore() !== undefined;
  }

  async run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T> {
    if (this.storage.getStore()) return work();
    const callbacks: Callback[] = [];
    const result = await this.prisma.$transaction(
      (client) => this.storage.run({ client, afterCommit: callbacks }, work),
      options?.timeoutMs === undefined ? undefined : { timeout: options.timeoutMs },
    );
    for (const callback of callbacks) this.invoke(callback);
    return result;
  }

  afterCommit(callback: Callback): void {
    const active = this.storage.getStore();
    if (active) active.afterCommit.push(callback);
    else this.invoke(callback);
  }

  private invoke(callback: Callback): void {
    // Outside the transaction's async context, so follow-up queries use the root client.
    void this.storage.exit(async () => {
      try {
        await callback();
      } catch (error) {
        this.logger.error({ err: error }, 'After-commit callback failed');
      }
    });
  }
}
