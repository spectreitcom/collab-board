import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable } from '@nestjs/common';

import type { TransactionManager } from '../../application';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from './prisma.service';

export type PrismaExecutor = PrismaService | Prisma.TransactionClient;

/**
 * Runs work inside a Prisma interactive transaction and exposes the transaction client through
 * AsyncLocalStorage, so repositories transparently join it via `executor`.
 * Nested `run` calls reuse the outer transaction.
 */
@Injectable()
export class PrismaTransactionManager implements TransactionManager {
  private readonly storage = new AsyncLocalStorage<Prisma.TransactionClient>();

  constructor(private readonly prisma: PrismaService) {}

  /** The active transaction client, or the root client outside a transaction. */
  get executor(): PrismaExecutor {
    return this.storage.getStore() ?? this.prisma;
  }

  get inTransaction(): boolean {
    return this.storage.getStore() !== undefined;
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.storage.getStore()) return work();
    return this.prisma.$transaction((tx) => this.storage.run(tx, work));
  }
}
