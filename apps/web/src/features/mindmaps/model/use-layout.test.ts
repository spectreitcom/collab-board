import type { MindMapTopic } from '@board/contracts';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { BOARD, topic, uuid } from '../test-fixtures';
import { computeMapLayout, DEFAULT_APPEARANCE } from './use-layout';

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

/** Root with two main topics, each with a child and a grandchild (the second one with two children). */
function smallMap(mainStyle: MindMapTopic['style'] = {}): Record<string, MindMapTopic> {
  const list = [
    topic(BOARD, null, 'a0', { title: 'Central' }),
    topic('m1', BOARD, 'a0', { side: 'RIGHT', title: 'Main one', style: mainStyle }),
    topic('m2', BOARD, 'a1', { side: 'LEFT', title: 'Main two' }),
    topic('c1', 'm1', 'a0', { title: 'Child' }),
    topic('g1', 'c1', 'a0', { title: 'Grandchild' }),
    topic('c2', 'm2', 'a0', { title: 'Child' }),
    topic('c3', 'm2', 'a1', { title: 'Second child' }),
    topic('g2', 'c2', 'a0', { title: 'Grandchild' }),
  ];
  return Object.fromEntries(list.map((t) => [t.id, t]));
}

describe('computeMapLayout appearance', () => {
  const size = (spacing: (typeof DEFAULT_APPEARANCE)['spacing']) => {
    const { bounds } = computeMapLayout(smallMap(), BOARD, new Set(), {
      ...DEFAULT_APPEARANCE,
      spacing,
    })!.layout;
    return { width: bounds.width, height: bounds.height };
  };

  it('lays out a COMPACT map smaller than a NORMAL one, and a SPACIOUS one larger', () => {
    const compact = size('COMPACT');
    const normal = size('NORMAL');
    const spacious = size('SPACIOUS');
    expect(compact.width).toBeLessThan(normal.width);
    expect(compact.height).toBeLessThan(normal.height);
    expect(spacious.width).toBeGreaterThan(normal.width);
  });

  it('returns the layout options it laid out with (the TREE indent included)', () => {
    const map = computeMapLayout(smallMap(), BOARD, new Set(), {
      ...DEFAULT_APPEARANCE,
      spacing: 'COMPACT',
    })!;
    expect(map.layoutOptions.levelGap.TREE).toBe(14);
    expect(map.appearance.spacing).toBe('COMPACT');
    expect(computeMapLayout(smallMap(), BOARD, new Set())!.layoutOptions.levelGap.TREE).toBe(24);
  });

  it('colours the connectors of all descendants with a main topic line override', () => {
    const map = computeMapLayout(
      smallMap({ lineColor: '#ff0000', lineWidth: 4 }),
      BOARD,
      new Set(),
    )!;
    for (const id of ['m1', 'c1', 'g1']) {
      expect(map.styles.get(id)).toMatchObject({ lineColor: '#ff0000', lineWidth: 4 });
    }
    expect(map.styles.get('g2')?.lineColor).not.toBe('#ff0000');
  });

  it('a descendant line override wins over the inherited one, for its own subtree', () => {
    const topics = smallMap({ lineColor: '#ff0000' });
    topics.c1 = { ...topics.c1!, style: { lineColor: '#00ff00' } };
    const map = computeMapLayout(topics, BOARD, new Set())!;
    expect(map.styles.get('m1')?.lineColor).toBe('#ff0000');
    expect(map.styles.get('c1')?.lineColor).toBe('#00ff00');
    expect(map.styles.get('g1')?.lineColor).toBe('#00ff00');
  });

  it('scales theme line widths with the lineWidth setting', () => {
    const normal = computeMapLayout(smallMap(), BOARD, new Set())!.styles.get('m1')!.lineWidth;
    const thick = computeMapLayout(smallMap(), BOARD, new Set(), {
      ...DEFAULT_APPEARANCE,
      lineWidth: 'THICK',
    })!.styles.get('m1')!.lineWidth;
    expect(thick).toBeCloseTo(normal * 1.6);
  });

  it('measures topics in the map font', () => {
    const map = computeMapLayout(smallMap(), BOARD, new Set(), {
      ...DEFAULT_APPEARANCE,
      fontFamily: 'MONO',
    })!;
    expect(map.fontStack).toContain('monospace');
    expect(map.contents.get('m1')?.font.family).toBe(map.fontStack);
  });
});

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
