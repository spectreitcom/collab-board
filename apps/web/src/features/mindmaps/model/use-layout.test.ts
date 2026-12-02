import type { MindMapTopic } from '@board/contracts';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { BOARD, topic, uuid } from '../test-fixtures';
import { computeMapLayout } from './use-layout';

/** jsdom has no canvas: a fake 2D context where every character is 8 px wide. */
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        font: '',
        measureText: (text: string) => ({ width: text.length * 8 }),
      }) as unknown as CanvasRenderingContext2D,
  );
});

/** A deterministic map of `count` topics (root included), up to 10 children each, with some content. */
function randomMap(count: number): Record<string, MindMapTopic> {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const topics: Record<string, MindMapTopic> = {
    [BOARD]: topic(BOARD, null, 'a0', { title: 'Central' }),
  };
  const ids = [BOARD];
  const childCount = new Map<string, number>();
  for (let i = 1; i < count; i++) {
    let parent = ids[Math.floor(random() * ids.length)]!;
    while ((childCount.get(parent) ?? 0) >= 10) parent = ids[Math.floor(random() * ids.length)]!;
    const n = childCount.get(parent) ?? 0;
    childCount.set(parent, n + 1);
    const id = uuid(10_000 + i);
    topics[id] = topic(id, parent, `a${n}`, {
      side: parent === BOARD ? (n % 2 === 0 ? 'RIGHT' : 'LEFT') : null,
      title: `Topic ${i} ${'word '.repeat(i % 5)}`.trim(),
      markers: i % 7 === 0 ? ['priority-1'] : [],
      labels: i % 11 === 0 ? ['Label'] : [],
      note: i % 13 === 0 ? 'A note' : '',
      style: i % 17 === 0 ? { fill: '#ff0000', bold: true } : {},
    });
    ids.push(id);
  }
  return topics;
}

describe.skipIf(Boolean(process.env.CI_SLOW))('computeMapLayout performance', () => {
  it('relayout after one edit on a 2 000-topic map takes < 16 ms on average', () => {
    const runs = 20;
    const base = randomMap(2_000);
    const ids = Object.keys(base).filter((id) => id !== BOARD);
    const collapsed = new Set<string>();
    // A different topic renamed each run (a new topics record, as the store produces). Built outside the timing.
    const edited = Array.from({ length: runs + 5 }, (_, run) => {
      const id = ids[(run * 97) % ids.length]!;
      return { ...base, [id]: { ...base[id]!, title: `Renamed ${run}` } };
    });

    // Warm-up: JIT and the measurement caches.
    for (let i = 0; i < 5; i++) {
      computeMapLayout(base, BOARD, collapsed);
      computeMapLayout(edited[runs + i]!, BOARD, collapsed);
    }

    let total = 0;
    for (let run = 0; run < runs; run++) {
      const start = performance.now();
      const result = computeMapLayout(edited[run]!, BOARD, collapsed);
      total += performance.now() - start;
      expect(result?.layout.boxes.size).toBe(2_000);
    }
    // Measured ≈ 5.4 ms on an Apple Silicon laptop (2026-12-02).
    expect(total / runs).toBeLessThan(16);
  });
});
