import { ApiError } from '@board/api-client';

const MESSAGES: Record<string, string> = {
  // Identity
  INVALID_CREDENTIALS: 'Invalid email or password.',
  EMAIL_ALREADY_TAKEN: 'An account with this email already exists.',
  // Workspaces
  WORKSPACE_NOT_FOUND: 'This workspace does not exist or you no longer have access to it.',
  WORKSPACE_PERMISSION_DENIED: 'You do not have permission to do that in this workspace.',
  ALREADY_WORKSPACE_MEMBER: 'This person is already a member of the workspace.',
  OWNER_CANNOT_LEAVE: 'Transfer ownership to another member before leaving.',
  WORKSPACE_MODIFIED: 'The workspace was changed by someone else. Please try again.',
  INVITATION_NOT_FOUND: 'This invitation is no longer valid.',
  INVITATION_EXPIRED: 'This invitation has expired. Ask for a new one.',
  INVITATION_EMAIL_MISMATCH: 'This invitation was sent to a different email address.',
  // Boards
  BOARD_NOT_FOUND: 'This board does not exist or you do not have access to it.',
  BOARD_PERMISSION_DENIED: 'You do not have permission to do that on this board.',
  BOARD_ARCHIVED: 'Archived boards are read-only. Restore the board first.',
  BOARD_VERSION_CONFLICT:
    'Someone else changed this board. Your view has been refreshed — please try again.',
  OWNER_PERMISSION_IMMUTABLE: "The board owner's access cannot be changed.",
  BOARD_INVITATION_NOT_FOUND: 'This invitation is no longer valid.',
  BOARD_INVITATION_EXPIRED: 'This invitation has expired. Ask for a new one.',
  BOARD_INVITATION_EMAIL_MISMATCH: 'This invitation was sent to a different email address.',
  SHARE_LINK_NOT_FOUND: 'This link is invalid or has expired.',
  LINK_SHARING_DISABLED: 'Link sharing is turned off for this board.',
  // Generic
  RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** User-facing message for a failed API request. Never exposes server internals. */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return (
      (error.reason && MESSAGES[error.reason]) ??
      MESSAGES[error.code] ??
      (error.status > 0 && error.status < 500 ? error.message : FALLBACK)
    );
  }
  return FALLBACK;
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}
