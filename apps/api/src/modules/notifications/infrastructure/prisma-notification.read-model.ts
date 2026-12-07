import {
  type Notification as NotificationContract,
  type NotificationList,
  NotificationSchema,
} from '@board/contracts';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type { NotificationListParams, NotificationReadModel } from '../domain';

type Executor = PrismaTransactionManager['executor'];
type Row = Awaited<ReturnType<Executor['notification']['findUniqueOrThrow']>>;

@Injectable()
export class PrismaNotificationReadModel implements NotificationReadModel {
  private readonly logger = new Logger(PrismaNotificationReadModel.name);

  constructor(private readonly tx: PrismaTransactionManager) {}

  async list(userId: string, query: NotificationListParams): Promise<NotificationList> {
    const rows = await this.tx.executor.notification.findMany({
      where: { userId, ...(query.unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, query.limit);
    const items = page.flatMap((row) => {
      const mapped = this.toContract(row);
      return mapped ? [mapped] : [];
    });
    return {
      items,
      nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  unreadCount(userId: string): Promise<number> {
    return this.tx.executor.notification.count({ where: { userId, readAt: null } });
  }

  async get(id: string): Promise<NotificationContract | null> {
    const row = await this.tx.executor.notification.findUnique({ where: { id } });
    return row ? this.toContract(row) : null;
  }

  /** Null (and logged) when the stored row does not match the contract. */
  private toContract(row: Row): NotificationContract | null {
    const result = NotificationSchema.safeParse({
      id: row.id,
      type: row.type,
      read: row.readAt !== null,
      createdAt: row.createdAt.toISOString(),
      actor: row.actorId ? { id: row.actorId, displayName: row.actorName ?? 'Someone' } : null,
      data: row.data,
    });
    if (result.success) return result.data;
    this.logger.warn(`Skipping notification ${row.id}: data does not match the contract`);
    return null;
  }
}
