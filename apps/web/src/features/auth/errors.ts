import { ApiError } from '@board/api-client';

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Invalid email or password.',
  EMAIL_ALREADY_TAKEN: 'An account with this email already exists.',
  RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
};

/** User-facing message for a failed auth request. Never exposes internals. */
export function authErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return (
      (error.reason && MESSAGES[error.reason]) ??
      MESSAGES[error.code] ??
      (error.status > 0 && error.status < 500
        ? error.message
        : 'Something went wrong. Please try again.')
    );
  }
  return 'Something went wrong. Please try again.';
}
