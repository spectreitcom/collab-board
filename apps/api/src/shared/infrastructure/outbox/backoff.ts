export const OUTBOX_RETRY = {
  maxAttempts: 8,
  baseDelayMs: 1_000,
  maxDelayMs: 5 * 60_000,
} as const;

/** Exponential backoff: 1 s, 2 s, 4 s, … capped at 5 min. `attempts` counts failures so far (≥ 1). */
export function retryDelayMs(attempts: number): number {
  return Math.min(
    OUTBOX_RETRY.baseDelayMs * 2 ** Math.max(0, attempts - 1),
    OUTBOX_RETRY.maxDelayMs,
  );
}
