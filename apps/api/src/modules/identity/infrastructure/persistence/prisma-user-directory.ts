import { Injectable } from '@nestjs/common';

import type { UserDirectory, UserSummary } from '../../../../shared/application';
import { PrismaTransactionManager } from '../../../../shared/infrastructure/prisma/prisma-transaction-manager';

/** Identity's published read interface for other modules (no password hashes, no sessions). */
@Injectable()
export class PrismaUserDirectory implements UserDirectory {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findByIds(ids: readonly string[]): Promise<UserSummary[]> {
    if (ids.length === 0) return [];
    return this.tx.executor.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, email: true, displayName: true },
    });
  }

  async findByEmail(email: string): Promise<UserSummary | null> {
    return this.tx.executor.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, email: true, displayName: true },
    });
  }
}
