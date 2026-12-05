import { describe, expect, it } from 'vitest';

import { laneAt, laneBands } from './pool.js';

describe('laneBands', () => {
  it('splits the height in proportion to the sizes, the last band ending at the bottom', () => {
    const bands = laneBands(300, [
      { id: 'a', size: 1 },
      { id: 'b', size: 2 },
      { id: 'c', size: 0.5 },
    ]);
    expect(bands.map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(bands[0]).toMatchObject({ top: 0 });
    expect(bands[0]!.height).toBeCloseTo(300 / 3.5);
    expect(bands[1]!.height).toBeCloseTo(600 / 3.5);
    expect(bands[2]!.top + bands[2]!.height).toBe(300);
  });

  it('returns no bands without lanes', () => {
    expect(laneBands(300, [])).toEqual([]);
  });
});

describe('laneAt', () => {
  const bands = laneBands(200, [
    { id: 'a', size: 1 },
    { id: 'b', size: 1 },
  ]);

  it('finds the band under a local height', () => {
    expect(laneAt(bands, 10)?.id).toBe('a');
    expect(laneAt(bands, 100)?.id).toBe('b');
    expect(laneAt(bands, 200)?.id).toBe('b');
    expect(laneAt(bands, 201)).toBeUndefined();
    expect(laneAt(bands, -1)).toBeUndefined();
  });
});
