import { Injectable } from '@nestjs/common';

import type { WorkspaceDirectory, WorkspaceMembershipSummary } from '../../../shared/application';
import { isUuid } from '../../../shared/domain';
import { PrismaTransactionManager } from '../../../shared/infrastructure/prisma/prisma-transaction-manager';
import type {
  WorkspaceInvitationView,
  WorkspaceReadModel,
  WorkspaceView,
} from '../application/ports';
import type { WorkspaceRole } from '../domain';

/** Read models over the module's own tables, plus the published WorkspaceDirectory for other modules. */
@Injectable()
export class PrismaWorkspaceReadModel implements WorkspaceReadModel, WorkspaceDirectory {
  constructor(private readonly tx: PrismaTransactionManager) {}

  async listForUser(userId: string): Promise<WorkspaceView[]> {
    if (!isUuid(userId)) return [];
    const memberships = await this.tx.executor.workspaceMember.findMany({
      where: { userId, workspace: { deletedAt: null } },
      include: { workspace: { include: { _count: { select: { members: true } } } } },
      orderBy: { workspace: { name: 'asc' } },
    });
    return memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      role: m.role,
      memberCount: m.workspace._count.members,
      createdAt: m.workspace.createdAt.toISOString(),
    }));
  }

  async getForUser(workspaceId: string, userId: string): Promise<WorkspaceView | null> {
    if (!isUuid(workspaceId) || !isUuid(userId)) return null;
    const m = await this.tx.executor.workspaceMember.findFirst({
      where: { workspaceId, userId, workspace: { deletedAt: null } },
      include: { workspace: { include: { _count: { select: { members: true } } } } },
    });
    return m
      ? {
          id: m.workspace.id,
          name: m.workspace.name,
          role: m.role,
          memberCount: m.workspace._count.members,
          createdAt: m.workspace.createdAt.toISOString(),
        }
      : null;
  }

  async members(
    workspaceId: string,
  ): Promise<Array<{ userId: string; role: WorkspaceRole; joinedAt: Date }>> {
    return this.tx.executor.workspaceMember.findMany({
      where: { workspaceId },
      select: { userId: true, role: true, joinedAt: true },
    });
  }

  async pendingInvitations(workspaceId: string, now: Date): Promise<WorkspaceInvitationView[]> {
    const rows = await this.tx.executor.workspaceInvitation.findMany({
      where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role === 'OWNER' ? 'ADMIN' : row.role,
      invitedBy: row.invitedBy,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  // --- WorkspaceDirectory (published to other modules) ---------------------------------------

  async membership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMembershipSummary | null> {
    if (!isUuid(workspaceId) || !isUuid(userId)) return null;
    const m = await this.tx.executor.workspaceMember.findFirst({
      where: { workspaceId, userId, workspace: { deletedAt: null } },
      select: { role: true, workspace: { select: { id: true, name: true } } },
    });
    return m
      ? { workspaceId: m.workspace.id, workspaceName: m.workspace.name, role: m.role }
      : null;
  }

  async memberships(userId: string): Promise<WorkspaceMembershipSummary[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.tx.executor.workspaceMember.findMany({
      where: { userId, workspace: { deletedAt: null } },
      select: { role: true, workspace: { select: { id: true, name: true } } },
    });
    return rows.map((m) => ({
      workspaceId: m.workspace.id,
      workspaceName: m.workspace.name,
      role: m.role,
    }));
  }

  async listMembers(workspaceId: string): Promise<Array<{ userId: string; role: WorkspaceRole }>> {
    if (!isUuid(workspaceId)) return [];
    return this.tx.executor.workspaceMember.findMany({
      where: { workspaceId, workspace: { deletedAt: null } },
      select: { userId: true, role: true },
    });
  }

  async describe(workspaceId: string): Promise<{ id: string; name: string } | null> {
    if (!isUuid(workspaceId)) return null;
    return this.tx.executor.workspace.findFirst({
      where: { id: workspaceId, deletedAt: null },
      select: { id: true, name: true },
    });
  }
}
