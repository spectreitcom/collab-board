import type { BoardRole, GrantableBoardRole } from '@board/contracts';

export const ROLE_LABEL: Record<BoardRole, string> = {
  OWNER: 'Owner',
  EDITOR: 'Editor',
  COMMENTER: 'Commenter',
  VIEWER: 'Viewer',
};

export const GRANTABLE_ROLES: readonly GrantableBoardRole[] = ['EDITOR', 'COMMENTER', 'VIEWER'];

const RANK: Record<BoardRole, number> = { VIEWER: 1, COMMENTER: 2, EDITOR: 3, OWNER: 4 };

/** Whether `role` gives more than `current` (no access counts as nothing). */
export const isStrongerRole = (role: BoardRole, current: BoardRole | null): boolean =>
  current === null || RANK[role] > RANK[current];
