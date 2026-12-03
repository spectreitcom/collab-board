import type { MindMapTopic } from '@board/contracts';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { THEMES } from '@board/mindmap-engine';

import { BOARD, boundary, relationship, summary, topic, uuid } from '../test-fixtures';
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

/** `smallMap` plus a summary over m2's children, a floating topic with a child, a boundary and relationships. */
function structuredMap() {
  const topics = {
    ...smallMap(),
    s: topic('s', 'm2', 'a5', { title: 'Summary', summaryId: 'sum' }),
    sc: topic('sc', 's', 'a0', { title: 'Summary child' }),
    f: topic('f', null, 'a0', { title: 'Floating', floatingPosition: { x: 400, y: -300 } }),
    fc: topic('fc', 'f', 'a0', { title: 'Floating child' }),
  };
  const structure = {
    relationships: { r: relationship('r', 'g1', 'f'), r2: relationship('r2', 'c1', 'c3') },
    boundaries: { g: boundary('g', 'm2', ['c2', 'c3'], { title: 'Group' }) },
    summaries: { sum: summary('sum', 'm2', ['c2', 'c3'], 's') },
  };
  return { topics, structure };
}

describe('computeMapLayout structure', () => {
  const layoutOf = (collapsed: ReadonlySet<string> = new Set()) => {
    const { topics, structure } = structuredMap();
    return computeMapLayout(
      topics,
      BOARD,
      collapsed,
      DEFAULT_APPEARANCE,
      () => undefined,
      structure,
    )!;
  };

  it('lays out floating topics and their subtrees at their positions, in the floating theme style', () => {
    const map = layoutOf();
    const box = map.layout.boxes.get('f')!;
    const root = map.layout.boxes.get(BOARD)!;
    expect(box.x + box.width / 2 - (root.x + root.width / 2)).toBeCloseTo(400);
    expect(box.y + box.height / 2 - (root.y + root.height / 2)).toBeCloseTo(-300);
    expect(map.layout.boxes.has('fc')).toBe(true);
    expect(map.layout.connectors.some((c) => c.from === 'f' && c.to === 'fc')).toBe(true);
    expect(map.styles.get('f')?.fill).toBe(THEMES.default.levels.floating.fill);
    expect(map.styles.get('fc')?.fill).toBe(THEMES.default.levels.sub.fill);
    expect(map.tree.floating).toEqual(['f']);
  });

  it('lays out summary topics beside their bracket, without a branch line', () => {
    const map = layoutOf();
    expect(map.layout.boxes.has('s')).toBe(true);
    expect(map.layout.boxes.has('sc')).toBe(true);
    expect(map.layout.connectors.some((c) => c.to === 's')).toBe(false);
    expect(map.layout.summaries.map((s) => s.id)).toEqual(['sum']);
    expect(map.tree.children.get('m2')).toEqual(['c2', 'c3']);
  });

  it('returns boundary outlines and relationship curves', () => {
    const map = layoutOf();
    expect(map.layout.boundaries.map((b) => b.id)).toEqual(['g']);
    expect(map.layout.relationships.map((r) => [r.id, r.dashed])).toEqual([
      ['r', false],
      ['r2', false],
    ]);
  });

  it('counts the summary topics of a folded topic among its hidden descendants', () => {
    const map = layoutOf(new Set(['m2']));
    // c2, c3, g2 and the summary topic s with its child sc.
    expect(map.hidden.get('m2')).toBe(5);
    expect(map.layout.boxes.has('s')).toBe(false);
  });

  it('draws a relationship to a folded endpoint from its nearest visible ancestor, dashed', () => {
    const map = layoutOf(new Set(['m1']));
    const curve = map.layout.relationships.find((r) => r.id === 'r')!;
    expect(curve.dashed).toBe(true);
    const m1 = map.layout.boxes.get('m1')!;
    const [x, y] = curve.points;
    expect(x! >= m1.x - 1e-9 && x! <= m1.x + m1.width + 1e-9).toBe(true);
    expect(y! >= m1.y - 1e-9 && y! <= m1.y + m1.height + 1e-9).toBe(true);
    expect(map.visible.relationships.find((r) => r.id === 'r')?.from).toBe('m1');
  });
});

describe('computeMapLayout focus', () => {
  const layoutOf = (focusId: string | null, collapsed: ReadonlySet<string> = new Set()) => {
    const { topics, structure } = structuredMap();
    return computeMapLayout(
      topics,
      BOARD,
      collapsed,
      DEFAULT_APPEARANCE,
      () => undefined,
      structure,
      focusId,
    )!;
  };

  it('lays out only the focus topic and its subtree, keeping the whole tree and the styles', () => {
    const map = layoutOf('m2');
    expect([...map.layout.boxes.keys()].sort()).toEqual(['c2', 'c3', 'g2', 'm2', 's', 'sc']);
    expect(map.visible.rootId).toBe('m2');
    expect(map.scope.rootId).toBe('m2');
    expect(map.tree.rootId).toBe(BOARD);
    expect(map.tree.nodes.has('m1')).toBe(true);
    expect(map.levels.get('m2')).toBe('main');
    expect(map.layout.boundaries.map((b) => b.id)).toEqual(['g']);
  });

  it('draws relationships to topics outside the focus dashed to the focus topic', () => {
    const map = layoutOf('m2');
    expect(map.layout.relationships.map((r) => [r.id, r.dashed])).toEqual([['r2', true]]);
    expect(map.visible.relationships.find((r) => r.id === 'r2')).toMatchObject({
      from: 'm2',
      to: 'c3',
    });
  });

  it('draws a folded focus topic unfolded; its folded descendants stay folded', () => {
    const map = layoutOf('m2', new Set(['m2', 'c2']));
    expect(map.layout.boxes.has('c3')).toBe(true);
    expect(map.layout.boxes.has('g2')).toBe(false);
    expect(map.hidden.has('m2')).toBe(false);
    expect(map.hidden.get('c2')).toBe(1);
    // Folds still apply within the focus, not to the scope.
    expect(map.scope.nodes.has('g2')).toBe(true);
  });

  it('focuses a floating subtree without the attached tree', () => {
    const map = layoutOf('f');
    expect([...map.layout.boxes.keys()].sort()).toEqual(['f', 'fc']);
    expect(map.layout.relationships).toEqual([]);
  });

  it('lays out the whole map without a focus, or for a focus that no longer exists', () => {
    const whole = layoutOf(null);
    expect(whole.scope).toBe(whole.tree);
    expect(whole.layout.boxes.has('f')).toBe(true);
    const map = layoutOf('missing');
    expect(map.visible.rootId).toBe(BOARD);
    expect(map.scope).toBe(map.tree);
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
