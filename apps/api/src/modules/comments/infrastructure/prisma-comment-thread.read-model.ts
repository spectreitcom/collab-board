import type { CommentThread, CommentUser } from '@board/contracts';
import { Inject, Injectable } from '@nestjs/common';

import { USER_DIRECTORY, type UserDirectory } from '../../../shared/application';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type { CommentThreadReadModel } from '../domain';

type Executor = PrismaTransactionManager['executor'];
type Row = NonNullable<Awaited<ReturnType<typeof findRows>>[number]>;

const UNKNOWN_USER = 'Unknown user';

function findRows(
  db: Executor,
  where: { id: string } | { boardId: string; status?: 'OPEN' | 'RESOLVED' },
) {
  return db.commentThread.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      comments: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { mentions: { select: { userId: true } } },
      },
    },
  });
}

@Injectable()
export class PrismaCommentThreadReadModel implements CommentThreadReadModel {
  constructor(
    private readonly tx: PrismaTransactionManager,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async listByBoard(
    boardId: string,
    status: 'OPEN' | 'RESOLVED' | 'ALL',
  ): Promise<CommentThread[]> {
    const rows = await findRows(
      this.tx.executor,
      status === 'ALL' ? { boardId } : { boardId, status },
    );
    return this.toContracts(rows);
  }

  async get(threadId: string): Promise<CommentThread | null> {
    const rows = await findRows(this.tx.executor, { id: threadId });
    return (await this.toContracts(rows))[0] ?? null;
  }

  /** One user lookup for the authors, resolvers and mentioned users of all the threads. */
  private async toContracts(rows: Row[]): Promise<CommentThread[]> {
    const ids = new Set<string>();
    for (const t of rows) {
      ids.add(t.createdBy);
      if (t.resolvedBy) ids.add(t.resolvedBy);
      for (const c of t.comments) {
        ids.add(c.authorId);
        for (const m of c.mentions) ids.add(m.userId);
      }
    }
    const names = new Map(
      (ids.size > 0 ? await this.users.findByIds([...ids]) : []).map((u) => [u.id, u.displayName]),
    );
    const user = (id: string): CommentUser => ({ id, displayName: names.get(id) ?? UNKNOWN_USER });
    return rows.map((t) => ({
      id: t.id,
      boardId: t.boardId,
      elementId: t.elementId,
      x: t.x,
      y: t.y,
      detachedX: t.detachedX,
      detachedY: t.detachedY,
      status: t.status,
      createdBy: user(t.createdBy),
      createdAt: t.createdAt.toISOString(),
      resolvedAt: t.resolvedAt?.toISOString() ?? null,
      resolvedBy: t.resolvedBy ? user(t.resolvedBy) : null,
      version: t.version,
      comments: t.comments.map((c) => ({
        id: c.id,
        threadId: c.threadId,
        author: user(c.authorId),
        body: c.deletedAt ? '' : c.body,
        mentions: c.deletedAt ? [] : c.mentions.map((m) => user(m.userId)),
        createdAt: c.createdAt.toISOString(),
        editedAt: c.editedAt?.toISOString() ?? null,
        deleted: c.deletedAt !== null,
      })),
    }));
  }
}
