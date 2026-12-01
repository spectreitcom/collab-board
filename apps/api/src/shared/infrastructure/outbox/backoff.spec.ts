import { OUTBOX_RETRY, retryDelayMs } from './backoff';

describe('retryDelayMs', () => {
  it('doubles the delay per attempt', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([1_000, 2_000, 4_000, 8_000]);
  });

  it('caps the delay', () => {
    expect(retryDelayMs(30)).toBe(OUTBOX_RETRY.maxDelayMs);
  });
});
