import { Injectable } from '@nestjs/common';

import { Email, type UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  type BoardId,
  BoardInvitation,
  type BoardInvitationId,
  type BoardInvitationRepository,
  ShareLink,
  type ShareLinkId,
  type ShareLinkRepository,
} from '../domain';

type Executor = PrismaTransactionManager['executor'];
type InvitationRow = Awaited<ReturnType<Executor['boardInvitation']['findUniqueOrThrow']>>;
type ShareLinkRow = Awaited<ReturnType<Executor['shareLink']['findUniqueOrThrow']>>;

function toInvitation(row: InvitationRow): BoardInvitation {
  return BoardInvitation.restore({
    ...row,
    id: row.id as BoardInvitationId,
    boardId: row.boardId as BoardId,
    email: Email.create(row.email),
    invitedBy: row.invitedBy as UserId,
    acceptedBy: row.acceptedBy as UserId | null,
  });
}

function toShareLink(row: ShareLinkRow): ShareLink {
  return ShareLink.restore({
    ...row,
    id: row.id as ShareLinkId,
    boardId: row.boardId as BoardId,
    createdBy: row.createdBy as UserId,
  });
}

@Injectable()
export class PrismaBoardInvitationRepository implements BoardInvitationRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: BoardInvitationId): Promise<BoardInvitation | null> {
    const row = await this.tx.executor.boardInvitation.findUnique({ where: { id } });
    return row ? toInvitation(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<BoardInvitation | null> {
    const row = await this.tx.executor.boardInvitation.findUnique({ where: { tokenHash } });
    return row ? toInvitation(row) : null;
  }

  async findPending(boardId: BoardId, now: Date, email?: Email): Promise<BoardInvitation[]> {
    const rows = await this.tx.executor.boardInvitation.findMany({
      where: {
        boardId,
        ...(email ? { email: email.value } : {}),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toInvitation);
  }

  async save(invitation: BoardInvitation): Promise<void> {
    const { id, email, ...rest } = invitation.toSnapshot();
    const data = { ...rest, email: email.value };
    await this.tx.executor.boardInvitation.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
  }
}

@Injectable()
export class PrismaShareLinkRepository implements ShareLinkRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: ShareLinkId): Promise<ShareLink | null> {
    const row = await this.tx.executor.shareLink.findUnique({ where: { id } });
    return row ? toShareLink(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<ShareLink | null> {
    const row = await this.tx.executor.shareLink.findUnique({ where: { tokenHash } });
    return row ? toShareLink(row) : null;
  }

  async findActive(boardId: BoardId, now: Date): Promise<ShareLink[]> {
    const rows = await this.tx.executor.shareLink.findMany({
      where: { boardId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toShareLink);
  }

  async save(link: ShareLink): Promise<void> {
    const { id, ...data } = link.toSnapshot();
    await this.tx.executor.shareLink.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
  }
}
