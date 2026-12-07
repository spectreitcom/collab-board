import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  Notification,
  type NotificationData,
  type NotificationKind,
  type NotificationRepository,
} from '../domain';

type Executor = PrismaTransactionManager['executor'];
type Row = Awaited<ReturnType<Executor['notification']['findUniqueOrThrow']>>;

function toNotification(row: Row): Notification {
  return Notification.restore({
    id: row.id,
    userId: row.userId,
    type: row.type,
    actor: row.actorId ? { id: row.actorId, displayName: row.actorName ?? 'Someone' } : null,
    data: row.data as NotificationData,
    subjectId: row.subjectId ?? '',
    sourceEventId: row.sourceEventId,
    readAt: row.readAt,
    createdAt: row.createdAt,
  });
}

@Injectable()
export class PrismaNotificationRepository implements NotificationRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async insertIfAbsent(notification: Notification): Promise<boolean> {
    const { count } = await this.tx.executor.notification.createMany({
      data: [
        {
          id: notification.id,
          userId: notification.userId,
          type: notification.type,
          actorId: notification.actor?.id ?? null,
          actorName: notification.actor?.displayName ?? null,
          data: notification.data as Prisma.InputJsonObject,
          subjectId: notification.subjectId,
          sourceEventId: notification.sourceEventId,
          createdAt: notification.createdAt,
          readAt: notification.readAt,
        },
      ],
      skipDuplicates: true,
    });
    return count > 0;
  }

  async findOwned(id: string, userId: string): Promise<Notification | null> {
    const row = await this.tx.executor.notification.findFirst({ where: { id, userId } });
    return row ? toNotification(row) : null;
  }

  async save(notification: Notification): Promise<void> {
    await this.tx.executor.notification.update({
      where: { id: notification.id },
      data: { readAt: notification.readAt },
    });
  }

  async delete(id: string): Promise<void> {
    await this.tx.executor.notification.deleteMany({ where: { id } });
  }

  async markAllRead(userId: string, now: Date): Promise<number> {
    const { count } = await this.tx.executor.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: now },
    });
    return count;
  }

  async markReadBySubject(userId: string | null, subjectId: string, now: Date): Promise<string[]> {
    const where = { subjectId, readAt: null, ...(userId ? { userId } : {}) };
    const rows = await this.tx.executor.notification.findMany({
      where,
      select: { userId: true },
      distinct: ['userId'],
    });
    if (rows.length === 0) return [];
    await this.tx.executor.notification.updateMany({ where, data: { readAt: now } });
    return rows.map((row) => row.userId);
  }

  async deleteBySubject(subjectId: string): Promise<string[]> {
    const rows = await this.tx.executor.notification.findMany({
      where: { subjectId },
      select: { userId: true },
      distinct: ['userId'],
    });
    if (rows.length === 0) return [];
    await this.tx.executor.notification.deleteMany({ where: { subjectId } });
    return rows.map((row) => row.userId);
  }

  async markReadByTarget(
    userId: string,
    type: NotificationKind,
    targetKey: 'workspaceId' | 'boardId',
    targetId: string,
    exceptId: string,
    now: Date,
  ): Promise<number> {
    const { count } = await this.tx.executor.notification.updateMany({
      where: {
        userId,
        type,
        readAt: null,
        id: { not: exceptId },
        data: { path: [targetKey], equals: targetId },
      },
      data: { readAt: now },
    });
    return count;
  }
}
