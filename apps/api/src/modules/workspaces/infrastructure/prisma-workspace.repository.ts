import { Injectable } from '@nestjs/common';

import { Email, type UserId } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import {
  type InvitationId,
  Workspace,
  WorkspaceConcurrencyException,
  type WorkspaceId,
  WorkspaceInvitation,
  type WorkspaceInvitationRepository,
  WorkspaceName,
  type WorkspaceRepository,
} from '../domain';

@Injectable()
export class PrismaWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: WorkspaceId): Promise<Workspace | null> {
    const row = await this.tx.executor.workspace.findUnique({
      where: { id },
      include: { members: true },
    });
    if (!row) return null;
    return Workspace.restore({
      id: row.id as WorkspaceId,
      name: WorkspaceName.create(row.name),
      members: row.members.map((m) => ({
        userId: m.userId as UserId,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
      version: row.version,
    });
  }

  /**
   * Optimistic concurrency on the whole aggregate: the version check guards against lost updates when two
   * managers change members at the same time. Members are rewritten (small sets per workspace).
   */
  async save(workspace: Workspace): Promise<void> {
    const s = workspace.toSnapshot();
    await this.tx.run(async () => {
      const db = this.tx.executor;
      if (s.version === 0) {
        await db.workspace.create({
          data: {
            id: s.id,
            name: s.name.value,
            version: 1,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          },
        });
      } else {
        const { count } = await db.workspace.updateMany({
          where: { id: s.id, version: s.version },
          data: {
            name: s.name.value,
            updatedAt: s.updatedAt,
            deletedAt: s.deletedAt,
            version: { increment: 1 },
          },
        });
        if (count === 0) throw new WorkspaceConcurrencyException();
        await db.workspaceMember.deleteMany({ where: { workspaceId: s.id } });
      }
      await db.workspaceMember.createMany({
        data: s.members.map((m) => ({
          workspaceId: s.id,
          userId: m.userId,
          role: m.role,
          joinedAt: m.joinedAt,
        })),
      });
    });
    workspace.markSaved();
  }
}

@Injectable()
export class PrismaWorkspaceInvitationRepository implements WorkspaceInvitationRepository {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async findById(id: InvitationId): Promise<WorkspaceInvitation | null> {
    const row = await this.tx.executor.workspaceInvitation.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<WorkspaceInvitation | null> {
    const row = await this.tx.executor.workspaceInvitation.findUnique({ where: { tokenHash } });
    return row ? toDomain(row) : null;
  }

  async findPendingByEmail(
    workspaceId: WorkspaceId,
    email: Email,
    now: Date,
  ): Promise<WorkspaceInvitation[]> {
    const rows = await this.tx.executor.workspaceInvitation.findMany({
      where: {
        workspaceId,
        email: email.value,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
    return rows.map(toDomain);
  }

  async save(invitation: WorkspaceInvitation): Promise<void> {
    const { id, email, ...rest } = invitation.toSnapshot();
    const data = { ...rest, email: email.value };
    await this.tx.executor.workspaceInvitation.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
  }
}

type InvitationRow = Awaited<
  ReturnType<PrismaTransactionManager['executor']['workspaceInvitation']['findUniqueOrThrow']>
>;

function toDomain(row: InvitationRow): WorkspaceInvitation {
  if (row.role === 'OWNER') throw new Error('Invitations never grant ownership');
  return WorkspaceInvitation.restore({
    id: row.id as InvitationId,
    workspaceId: row.workspaceId as WorkspaceId,
    email: Email.create(row.email),
    role: row.role,
    tokenHash: row.tokenHash,
    invitedBy: row.invitedBy as UserId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    acceptedAt: row.acceptedAt,
    acceptedBy: row.acceptedBy as UserId | null,
    revokedAt: row.revokedAt,
  });
}
