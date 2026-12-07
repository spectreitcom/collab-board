import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  type CommentProps,
  CommentThread,
  type CommentThreadRepository,
  CommentThreadVersionConflictException,
} from '../domain';

type Executor = PrismaTransactionManager['executor'];
type Row = NonNullable<Awaited<ReturnType<typeof findOne>>>;

const include = {
  comments: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { mentions: { select: { userId: true } } },
  },
} satisfies Prisma.CommentThreadInclude;

function findOne(db: Executor, where: { id: string } | { comments: { some: { id: string } } }) {
  return db.commentThread.findFirst({ where, include });
}

function toThread(row: Row): CommentThread {
  const comments: CommentProps[] = row.comments.map((c) => ({
    id: c.id,
    authorId: c.authorId,
    body: c.body,
    mentionIds: c.mentions.map((m) => m.userId),
    createdAt: c.createdAt,
    editedAt: c.editedAt,
    deletedAt: c.deletedAt,
  }));
  return CommentThread.restore(
    {
      id: row.id,
      boardId: row.boardId,
      elementId: row.elementId,
      x: row.x,
      y: row.y,
      detachedX: row.detachedX,
      detachedY: row.detachedY,
      status: row.status,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
      resolvedBy: row.resolvedBy,
      version: row.version,
    },
    comments,
  );
}

@Injectable()
export class PrismaCommentThreadRepository implements CommentThreadRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: string): Promise<CommentThread | null> {
    const row = await findOne(this.tx.executor, { id });
    return row ? toThread(row) : null;
  }

  async findByCommentId(commentId: string): Promise<CommentThread | null> {
    const row = await findOne(this.tx.executor, { comments: { some: { id: commentId } } });
    return row ? toThread(row) : null;
  }

  async findAttachedTo(boardId: string, elementIds: readonly string[]): Promise<CommentThread[]> {
    if (elementIds.length === 0) return [];
    const rows = await this.tx.executor.commentThread.findMany({
      where: { boardId, elementId: { in: [...elementIds] } },
      include,
    });
    return rows.map(toThread);
  }

  async save(thread: CommentThread): Promise<void> {
    await this.tx.run(async () => {
      const db = this.tx.executor;
      const data = {
        elementId: thread.elementId,
        x: thread.x,
        y: thread.y,
        detachedX: thread.detachedX,
        detachedY: thread.detachedY,
        status: thread.status,
        resolvedAt: thread.resolvedAt,
        resolvedBy: thread.resolvedBy,
      };
      const { count } = await db.commentThread.updateMany({
        where: { id: thread.id, version: thread.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (count === 0) {
        if (await db.commentThread.findUnique({ where: { id: thread.id }, select: { id: true } }))
          throw new CommentThreadVersionConflictException(thread.version);
        await db.commentThread.create({
          data: {
            ...data,
            id: thread.id,
            boardId: thread.boardId,
            createdBy: thread.createdBy,
            createdAt: thread.createdAt,
            version: thread.version,
          },
        });
      }
      await this.saveComments(db, thread);
    });
  }

  async delete(thread: CommentThread): Promise<void> {
    const { count } = await this.tx.executor.commentThread.deleteMany({
      where: { id: thread.id, version: thread.version },
    });
    if (count === 0) {
      if (
        await this.tx.executor.commentThread.findUnique({
          where: { id: thread.id },
          select: { id: true },
        })
      )
        throw new CommentThreadVersionConflictException(thread.version);
    }
  }

  /** Writes only the comments that are new or differ from the stored row; mentions are stored as a set. */
  private async saveComments(db: Executor, thread: CommentThread): Promise<void> {
    const stored = new Map(
      (
        await db.comment.findMany({
          where: { threadId: thread.id },
          select: { id: true, body: true, editedAt: true, deletedAt: true },
        })
      ).map((c) => [c.id, c]),
    );
    for (const c of thread.comments) {
      const old = stored.get(c.id);
      if (
        old &&
        old.body === c.body &&
        old.editedAt?.getTime() === c.editedAt?.getTime() &&
        old.deletedAt?.getTime() === c.deletedAt?.getTime()
      )
        continue;
      const row = { body: c.body, editedAt: c.editedAt, deletedAt: c.deletedAt };
      if (old) await db.comment.update({ where: { id: c.id }, data: row });
      else
        await db.comment.create({
          data: {
            ...row,
            id: c.id,
            threadId: thread.id,
            authorId: c.authorId,
            createdAt: c.createdAt,
          },
        });
      await db.commentMention.deleteMany({
        where: { commentId: c.id, userId: { notIn: [...c.mentionIds] } },
      });
      if (c.mentionIds.length > 0)
        await db.commentMention.createMany({
          data: c.mentionIds.map((userId) => ({ commentId: c.id, userId })),
          skipDuplicates: true,
        });
    }
  }
}
