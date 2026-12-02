import { presenceColor, TokenBucket } from './presence';

describe('presence', () => {
  it('gives a user the same colour everywhere', () => {
    const id = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    expect(presenceColor(id)).toBe(presenceColor(id));
    expect(presenceColor(id)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('rate-limits with a refilling token bucket', () => {
    const bucket = new TokenBucket(2, 4, 0);
    expect([bucket.take(0), bucket.take(0), bucket.take(0)]).toEqual([true, true, false]);
    expect(bucket.take(100)).toBe(false); // 0.4 tokens
    expect(bucket.take(250)).toBe(true); // 1 token after another 150 ms
    expect(bucket.take(10_000)).toBe(true); // refilled up to the capacity
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(false);
  });
});
