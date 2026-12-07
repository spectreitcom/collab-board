import type { BoardRole, Notification } from '@board/contracts';

const ROLE_LABEL: Record<BoardRole | 'ADMIN' | 'MEMBER' | 'GUEST', string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MEMBER: 'Member',
  GUEST: 'Guest',
  EDITOR: 'Editor',
  COMMENTER: 'Commenter',
  VIEWER: 'Viewer',
};

const withArticle = (label: string): string => `${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label}`;

/** One-line description of a notification, used by the list and the toasts. */
export function notificationText(n: Notification): string {
  const actor = n.actor?.displayName ?? 'Someone';
  switch (n.type) {
    case 'WORKSPACE_INVITATION':
      return `${actor} invited you to the workspace "${n.data.workspaceName}" as ${ROLE_LABEL[n.data.role]}`;
    case 'BOARD_INVITATION':
      return `${actor} invited you to the board "${n.data.boardName}" as ${ROLE_LABEL[n.data.role]}`;
    case 'BOARD_PERMISSION_CHANGED':
      return n.data.role
        ? `You are now ${withArticle(ROLE_LABEL[n.data.role])} on "${n.data.boardName}"`
        : `Your role on "${n.data.boardName}" was removed`;
    case 'USER_MENTION':
      return `${actor} mentioned you on "${n.data.boardName}": ${n.data.excerpt}`;
    case 'COMMENT_REPLY':
      return `${actor} replied on "${n.data.boardName}": ${n.data.excerpt}`;
  }
}
