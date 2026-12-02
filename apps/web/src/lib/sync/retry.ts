import { ApiError } from '@board/api-client';

/** Delays before re-sending a batch that failed for transient reasons (the last one repeats). */
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export function retryDelay(attempt: number): number {
  return RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]!;
}

/** Whether a failed batch should be re-sent unchanged (same operation id) later. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return (
    error.code === 'NETWORK_ERROR' ||
    error.code === 'UNKNOWN_ERROR' ||
    error.code === 'INVALID_RESPONSE' ||
    error.code === 'UNAUTHENTICATED' ||
    error.code === 'RATE_LIMITED' ||
    error.status >= 500
  );
}
