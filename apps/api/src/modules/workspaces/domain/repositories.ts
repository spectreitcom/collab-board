import type { Email } from '../../../shared/domain';
import type { Workspace } from './workspace';
import type { InvitationId, WorkspaceId } from './workspace-ids';
import type { WorkspaceInvitation } from './workspace-invitation';

export const WORKSPACE_REPOSITORY = Symbol('WorkspaceRepository');
export interface WorkspaceRepository {
  findById(id: WorkspaceId): Promise<Workspace | null>;
  /** Persists the aggregate; throws WorkspaceConcurrencyException if it changed since it was loaded. */
  save(workspace: Workspace): Promise<void>;
}

export const INVITATION_REPOSITORY = Symbol('WorkspaceInvitationRepository');
export interface WorkspaceInvitationRepository {
  findById(id: InvitationId): Promise<WorkspaceInvitation | null>;
  findByTokenHash(tokenHash: string): Promise<WorkspaceInvitation | null>;
  findPendingByEmail(
    workspaceId: WorkspaceId,
    email: Email,
    now: Date,
  ): Promise<WorkspaceInvitation[]>;
  save(invitation: WorkspaceInvitation): Promise<void>;
}
