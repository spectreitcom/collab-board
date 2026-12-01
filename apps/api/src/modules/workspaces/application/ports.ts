import type { WorkspaceRole } from '../domain';

export interface WorkspaceView {
  id: string;
  name: string;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: string;
}

export interface WorkspaceMemberView {
  userId: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceInvitationView {
  id: string;
  email: string;
  role: Exclude<WorkspaceRole, 'OWNER'>;
  invitedBy: string;
  expiresAt: string;
  createdAt: string;
}

/** Query-side access to the module's own tables (CQRS read models). */
export const WORKSPACE_READ_MODEL = Symbol('WorkspaceReadModel');
export interface WorkspaceReadModel {
  listForUser(userId: string): Promise<WorkspaceView[]>;
  getForUser(workspaceId: string, userId: string): Promise<WorkspaceView | null>;
  members(
    workspaceId: string,
  ): Promise<Array<{ userId: string; role: WorkspaceRole; joinedAt: Date }>>;
  pendingInvitations(workspaceId: string, now: Date): Promise<WorkspaceInvitationView[]>;
}
