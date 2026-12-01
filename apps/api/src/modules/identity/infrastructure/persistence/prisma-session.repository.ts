import { Injectable } from '@nestjs/common';

import { PrismaTransactionManager } from '../../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type { Session, SessionId, SessionRepository, UserId } from '../../domain';
import { SessionMapper } from './identity.mappers';

@Injectable()
export class PrismaSessionRepository implements SessionRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: SessionId): Promise<Session | null> {
    const row = await this.tx.executor.session.findUnique({ where: { id } });
    return row ? SessionMapper.toDomain(row) : null;
  }

  async findActiveByUserId(userId: UserId, now: Date): Promise<Session[]> {
    const rows = await this.tx.executor.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: 'desc' },
    });
    return rows.map((row) => SessionMapper.toDomain(row));
  }

  async save(session: Session): Promise<void> {
    const { id, ...data } = SessionMapper.toRow(session);
    await this.tx.executor.session.upsert({ where: { id }, create: { id, ...data }, update: data });
  }
}
