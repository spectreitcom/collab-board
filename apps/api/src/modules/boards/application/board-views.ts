import { Inject, Injectable } from '@nestjs/common';

import {
  WORKSPACE_DIRECTORY,
  type WorkspaceDirectory,
  type WorkspaceMembershipSummary,
} from '../../../shared/application';
import {
  BoardAccessPolicy,
  BoardNotFoundException,
  BoardWorkspaceNotFoundException,
} from '../domain';
import { BOARD_READ_MODEL, type BoardReadModel, type BoardRecord, type BoardView } from './views';

/** Builds client-facing views: applies BoardAccessPolicy to each record and drops boards the caller cannot see. */
@Injectable()
export class BoardViews {
  constructor(
    @Inject(BOARD_READ_MODEL) private readonly readModel: BoardReadModel,
    @Inject(WORKSPACE_DIRECTORY) private readonly workspaces: WorkspaceDirectory,
  ) {}

  async byId(boardId: string, userId: string): Promise<BoardView> {
    const record = await this.readModel.findOne(boardId, userId);
    const membership = record ? await this.workspaces.membership(record.workspaceId, userId) : null;
    const view = record && membership ? toView(record, membership, userId) : null;
    if (!view) throw new BoardNotFoundException();
    return view;
  }

  async list(
    userId: string,
    options: {
      workspaceId?: string;
      query?: string;
      status?: 'ACTIVE' | 'ARCHIVED';
      favoritesOnly?: boolean;
      limit?: number;
    },
  ): Promise<BoardView[]> {
    const memberships = (await this.workspaces.memberships(userId)).filter(
      (m) => !options.workspaceId || m.workspaceId === options.workspaceId,
    );
    if (memberships.length === 0) {
      // Listing one workspace's boards as a non-member: 404 like the Workspaces module (no existence leak).
      if (options.workspaceId) throw new BoardWorkspaceNotFoundException();
      return [];
    }
    const byWorkspace = new Map(memberships.map((m) => [m.workspaceId, m]));
    const records = await this.readModel.search({
      workspaces: memberships.map((m) => ({ workspaceId: m.workspaceId, role: m.role })),
      userId,
      status: options.status ?? 'ACTIVE',
      query: options.query,
      favoritesOnly: options.favoritesOnly,
      limit: options.limit ?? 100,
    });
    return records.flatMap((record) => {
      const view = toView(record, byWorkspace.get(record.workspaceId)!, userId);
      return view ? [view] : [];
    });
  }
}

function toView(
  record: BoardRecord,
  membership: WorkspaceMembershipSummary,
  userId: string,
): BoardView | null {
  const { role, canView, ...permissions } = BoardAccessPolicy.evaluate(record, {
    userId,
    workspaceRole: membership.role,
    explicitRole: record.explicitRole,
  });
  if (!role || !canView) return null;
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    workspaceName: membership.workspaceName,
    ownerId: record.ownerId,
    name: record.name,
    description: record.description,
    thumbnailUrl: record.thumbnailUrl,
    visibility: record.visibility,
    kind: record.kind,
    status: record.status,
    version: record.version,
    role,
    permissions,
    isFavorite: record.isFavorite,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    archivedAt: record.archivedAt?.toISOString() ?? null,
  };
}
