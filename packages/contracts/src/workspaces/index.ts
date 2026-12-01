import { z } from 'zod';

import { EmailSchema } from '../auth/index.js';
import { IdSchema } from '../common/ids.js';
import { WorkspaceRoleSchema } from '../enums/workspace-role.js';

export const WORKSPACE_NAME_MAX_LENGTH = 80;

export const WorkspaceNameSchema = z.string().trim().min(1).max(WORKSPACE_NAME_MAX_LENGTH);

/** Roles that can be granted through invitations or role changes (ownership is transferred, never granted). */
export const AssignableWorkspaceRoleSchema = z.enum(['ADMIN', 'MEMBER', 'GUEST']);
export type AssignableWorkspaceRole = z.infer<typeof AssignableWorkspaceRoleSchema>;

// ---------------------------------------------------------------------------------------------
// Requests

export const CreateWorkspaceRequestSchema = z.object({ name: WorkspaceNameSchema });
export type CreateWorkspaceRequest = z.infer<typeof CreateWorkspaceRequestSchema>;

export const RenameWorkspaceRequestSchema = z.object({ name: WorkspaceNameSchema });
export type RenameWorkspaceRequest = z.infer<typeof RenameWorkspaceRequestSchema>;

export const InviteWorkspaceMemberRequestSchema = z.object({
  email: EmailSchema,
  role: AssignableWorkspaceRoleSchema,
});
export type InviteWorkspaceMemberRequest = z.infer<typeof InviteWorkspaceMemberRequestSchema>;

export const ChangeWorkspaceMemberRoleRequestSchema = z.object({
  role: AssignableWorkspaceRoleSchema,
});
export type ChangeWorkspaceMemberRoleRequest = z.infer<
  typeof ChangeWorkspaceMemberRoleRequestSchema
>;

export const TransferWorkspaceOwnershipRequestSchema = z.object({ userId: IdSchema });
export type TransferWorkspaceOwnershipRequest = z.infer<
  typeof TransferWorkspaceOwnershipRequestSchema
>;

// ---------------------------------------------------------------------------------------------
// Responses

export const WorkspaceSchema = z.object({
  id: IdSchema,
  name: z.string(),
  /** Role of the requesting user. */
  role: WorkspaceRoleSchema,
  memberCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const WorkspaceListResponseSchema = z.object({ items: z.array(WorkspaceSchema) });
export type WorkspaceListResponse = z.infer<typeof WorkspaceListResponseSchema>;

export const WorkspaceMemberSchema = z.object({
  userId: IdSchema,
  email: z.string(),
  displayName: z.string(),
  role: WorkspaceRoleSchema,
  joinedAt: z.iso.datetime(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;

export const WorkspaceMemberListResponseSchema = z.object({
  items: z.array(WorkspaceMemberSchema),
});
export type WorkspaceMemberListResponse = z.infer<typeof WorkspaceMemberListResponseSchema>;

export const WorkspaceInvitationSchema = z.object({
  id: IdSchema,
  email: z.string(),
  role: AssignableWorkspaceRoleSchema,
  invitedBy: IdSchema,
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type WorkspaceInvitation = z.infer<typeof WorkspaceInvitationSchema>;

export const WorkspaceInvitationListResponseSchema = z.object({
  items: z.array(WorkspaceInvitationSchema),
});
export type WorkspaceInvitationListResponse = z.infer<typeof WorkspaceInvitationListResponseSchema>;

/**
 * Returned once, when the invitation is created. Email delivery arrives with notifications; until then the inviter
 * shares the link. Only a hash of the token is stored.
 */
export const CreatedWorkspaceInvitationSchema = z.object({
  invitation: WorkspaceInvitationSchema,
  token: z.string().min(1),
});
export type CreatedWorkspaceInvitation = z.infer<typeof CreatedWorkspaceInvitationSchema>;

export const AcceptedWorkspaceInvitationSchema = z.object({ workspaceId: IdSchema });
export type AcceptedWorkspaceInvitation = z.infer<typeof AcceptedWorkspaceInvitationSchema>;
