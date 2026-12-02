import type { UserId } from '../../../shared/domain';
import type { BoardStatus, BoardVisibility } from './board';

export type BoardRole = 'OWNER' | 'EDITOR' | 'COMMENTER' | 'VIEWER';
export type WorkspaceRoleForAccess = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

export interface BoardAccessTarget {
  ownerId: UserId | string;
  visibility: BoardVisibility;
  status: BoardStatus;
}

export interface BoardAccessSubject {
  userId: UserId | string;
  /** Role in the board's workspace; null when not a member or the workspace is deleted. */
  workspaceRole: WorkspaceRoleForAccess | null;
  /** Role granted to this user on this board (BoardPermission), if any. */
  explicitRole?: GrantableBoardRole | null;
}

/** Roles that can be granted on a board; ownership is never granted (spec 12). */
export type GrantableBoardRole = Exclude<BoardRole, 'OWNER'>;
export const GRANTABLE_BOARD_ROLES: readonly GrantableBoardRole[] = [
  'EDITOR',
  'COMMENTER',
  'VIEWER',
];

const RANK: Record<BoardRole, number> = { VIEWER: 1, COMMENTER: 2, EDITOR: 3, OWNER: 4 };

/** The stronger of two roles. */
export function strongerRole(a: BoardRole | null, b: BoardRole | null): BoardRole | null {
  if (!a) return b;
  if (!b) return a;
  return RANK[a] >= RANK[b] ? a : b;
}

export interface BoardPermissions {
  canView: boolean;
  canEdit: boolean;
  canComment: boolean;
  canManage: boolean;
  canDelete: boolean;
}

const MATRIX: Record<BoardRole, Omit<BoardPermissions, 'canView'>> = {
  OWNER: { canEdit: true, canComment: true, canManage: true, canDelete: true },
  EDITOR: { canEdit: true, canComment: true, canManage: false, canDelete: false },
  COMMENTER: { canEdit: false, canComment: true, canManage: false, canDelete: false },
  VIEWER: { canEdit: false, canComment: false, canManage: false, canDelete: false },
};

const NO_ACCESS: BoardPermissions = {
  canView: false,
  canEdit: false,
  canComment: false,
  canManage: false,
  canDelete: false,
};

/**
 * Centralized board authorization (spec section 12). Used by REST now and by WebSocket operations later.
 *
 * - Deleted boards and non-members of the workspace: no access.
 * - The board owner: OWNER.
 * - Workspace-visible boards: workspace owners/admins manage them (OWNER), members get default VIEWER access,
 *   guests nothing.
 * - Private boards: only the owner. Workspace membership never grants access to private boards.
 * - Explicit board permissions (granted to workspace members, guests included) add access: the effective role is the
 *   stronger of the workspace-derived and the explicit role — also on private boards. Share links: later.
 */
export const BoardAccessPolicy = {
  resolveRole(board: BoardAccessTarget, subject: BoardAccessSubject): BoardRole | null {
    if (board.status === 'DELETED' || subject.workspaceRole === null) return null;
    if (board.ownerId === subject.userId) return 'OWNER';
    return strongerRole(
      BoardAccessPolicy.workspaceRole(board, subject.workspaceRole),
      subject.explicitRole ?? null,
    );
  },

  /** Default access from workspace membership alone. */
  workspaceRole(board: BoardAccessTarget, workspaceRole: WorkspaceRoleForAccess): BoardRole | null {
    if (board.visibility === 'PRIVATE') return null;
    switch (workspaceRole) {
      case 'OWNER':
      case 'ADMIN':
        return 'OWNER';
      case 'MEMBER':
        return 'VIEWER';
      case 'GUEST':
        return null;
    }
  },

  /** Archived boards are read-only: only lifecycle management (restore, delete) remains. */
  permissions(role: BoardRole | null, status: BoardStatus): BoardPermissions {
    if (!role || status === 'DELETED') return NO_ACCESS;
    const base = MATRIX[role];
    if (status === 'ARCHIVED') {
      return {
        canView: true,
        canEdit: false,
        canComment: false,
        canManage: base.canManage,
        canDelete: base.canDelete,
      };
    }
    return { canView: true, ...base };
  },

  evaluate(
    board: BoardAccessTarget,
    subject: BoardAccessSubject,
  ): { role: BoardRole | null } & BoardPermissions {
    const role = BoardAccessPolicy.resolveRole(board, subject);
    return { role, ...BoardAccessPolicy.permissions(role, board.status) };
  },
} as const;
