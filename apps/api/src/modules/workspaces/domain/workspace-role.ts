export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
export type AssignableWorkspaceRole = Exclude<WorkspaceRole, 'OWNER'>;

/** Owners and admins manage the workspace; members create boards; guests only see what is shared with them. */
export const WorkspaceRoles = {
  isManager: (role: WorkspaceRole | null): boolean => role === 'OWNER' || role === 'ADMIN',
  canCreateBoards: (role: WorkspaceRole | null): boolean =>
    role === 'OWNER' || role === 'ADMIN' || role === 'MEMBER',
} as const;
