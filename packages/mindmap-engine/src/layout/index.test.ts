import { describe, expect, it } from 'vitest';

import { buildTree, childrenOf, summaryTopicsOf, visibleTree } from '../tree.js';
import type {
  MindMapLayoutKind,
  MindMapLayoutResult,
  MindMapTree,
  RangeInput,
  Rect,
  TopicBox,
  TopicNode,
} from '../types.js';
import { layoutMindMap, layoutWithCache } from './index.js';
import { ShapeCache } from './logic.js';

const LAYOUTS: readonly MindMapLayoutKind[] = [
  'MAP',
  'LOGIC_RIGHT',
  'LOGIC_LEFT',
  'ORG_DOWN',
  'TREE',
];
const EXPECTED_SIDE: Partial<Record<MindMapLayoutKind, TopicBox['side']>> = {
  LOGIC_RIGHT: 'RIGHT',
  LOGIC_LEFT: 'LEFT',
  ORG_DOWN: 'DOWN',
  TREE: 'INDENT',
};

/** mulberry32: small seeded PRNG so generated trees are the same on every run. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Random tree of `count` topics with sizes 20–600 × 20–400. Order keys come from a tiny alphabet so ties (broken
 * by id) occur. With `tallBox`, one topic is as tall as a 2 000-character title wrapped at the maximum width.
 */
function randomNodes(count: number, seed: number, tallBox = false): TopicNode[] {
  const random = prng(seed);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const nodes: TopicNode[] = [];
  for (let i = 0; i < count; i++) {
    const id = `t${i.toString().padStart(4, '0')}`;
    // Bias towards recent topics so the trees get deep as well as wide.
    const parentIndex =
      i === 0 ? -1 : random() < 0.5 ? int(Math.max(0, i - 4), i - 1) : int(0, i - 1);
    const parentId = parentIndex < 0 ? null : nodes[parentIndex]!.id;
    nodes.push({
      id,
      parentId,
      orderKey: `a${'0123'[int(0, 3)]}`,
      side: parentIndex === 0 ? (random() < 0.5 ? 'LEFT' : 'RIGHT') : null,
      width: int(20, 600),
      height: int(20, 400),
    });
  }
  if (tallBox && count > 1) {
    const index = Math.floor(count / 2);
    nodes[index] = { ...nodes[index]!, width: 600, height: 12_000 };
  }
  return nodes;
}

function overlaps(a: TopicBox, b: TopicBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function expectNoOverlap(result: MindMapLayoutResult): void {
  const boxes = [...result.boxes.entries()].sort((a, b) => a[1].x - b[1].x);
  for (let i = 0; i < boxes.length; i++) {
    const [idA, a] = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j++) {
      const [idB, b] = boxes[j]!;
      if (b.x >= a.x + a.width) break; // sorted by x: no later box can overlap `a`
      if (overlaps(a, b)) throw new Error(`${idA} overlaps ${idB}`);
    }
  }
}

function expectChildrenOnTheirSide(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  result: MindMapLayoutResult,
): void {
  const root = result.boxes.get(tree.rootId)!;
  for (const [id, box] of result.boxes) {
    if (id === tree.rootId) continue;
    const node = tree.nodes.get(id)!;
    const parent = result.boxes.get(node.parentId!)!;
    const expected = EXPECTED_SIDE[layout];
    if (expected) expect(box.side).toBe(expected);
    switch (box.side) {
      case 'RIGHT':
        expect(box.x).toBeGreaterThan(parent.x + parent.width);
        expect(box.x).toBeGreaterThan(root.x + root.width);
        break;
      case 'LEFT':
        expect(box.x + box.width).toBeLessThan(parent.x);
        expect(box.x + box.width).toBeLessThan(root.x);
        break;
      case 'DOWN':
        expect(box.y).toBeGreaterThan(parent.y + parent.height);
        break;
      case 'INDENT':
        expect(box.x).toBe(parent.x + 24);
        expect(box.y).toBeGreaterThan(parent.y + parent.height);
        break;
    }
  }
  if (layout === 'MAP') {
    for (const childId of childrenOf(tree, tree.rootId)) {
      expect(result.boxes.get(childId)!.side).toBe(tree.nodes.get(childId)!.side ?? 'RIGHT');
    }
  }
}

function expectSiblingsInOrder(
  tree: MindMapTree,
  layout: MindMapLayoutKind,
  result: MindMapLayoutResult,
): void {
  for (const parentId of tree.nodes.keys()) {
    const siblings = childrenOf(tree, parentId).map((id) => result.boxes.get(id)!);
    const groups =
      layout === 'MAP' && parentId === tree.rootId
        ? [siblings.filter((b) => b.side === 'LEFT'), siblings.filter((b) => b.side === 'RIGHT')]
        : [siblings];
    for (const group of groups) {
      for (let i = 1; i < group.length; i++) {
        const previous = group[i - 1]!;
        const current = group[i]!;
        if (layout === 'ORG_DOWN')
          expect(current.x).toBeGreaterThanOrEqual(previous.x + previous.width);
        else expect(current.y).toBeGreaterThanOrEqual(previous.y + previous.height);
      }
    }
  }
}

describe('layoutMindMap invariants', () => {
  const cases = [
    { count: 1, seed: 1 },
    { count: 5, seed: 2 },
    { count: 50, seed: 3 },
    { count: 50, seed: 4, tallBox: true },
    { count: 2_000, seed: 5 },
    { count: 2_000, seed: 6, tallBox: true },
  ];

  for (const layout of LAYOUTS) {
    for (const { count, seed, tallBox } of cases) {
      it(`${layout}: ${count} topics (seed ${seed}${tallBox ? ', tall box' : ''})`, () => {
        const tree = buildTree(randomNodes(count, seed, tallBox), 't0000');
        const result = layoutMindMap(tree, layout);

        expect(result.boxes.size).toBe(count);
        expect(result.connectors).toHaveLength(count - 1);
        const root = result.boxes.get('t0000')!;
        expect(root.x + root.width / 2).toBeCloseTo(0);
        expect(root.y + root.height / 2).toBeCloseTo(0);
        for (const [id, box] of result.boxes) {
          const node = tree.nodes.get(id)!;
          expect([box.width, box.height]).toEqual([node.width, node.height]);
        }

        expectNoOverlap(result);
        expectChildrenOnTheirSide(tree, layout, result);
        expectSiblingsInOrder(tree, layout, result);

        // Deterministic: a freshly built tree from the same input gives a deep-equal result.
        const again = layoutMindMap(buildTree(randomNodes(count, seed, tallBox), 't0000'), layout);
        expect(again).toEqual(result);
      });
    }
  }

  it('bounds contain every box', () => {
    const tree = buildTree(randomNodes(50, 7), 't0000');
    for (const layout of LAYOUTS) {
      const { boxes, bounds } = layoutMindMap(tree, layout);
      const xs = [...boxes.values()].flatMap((b) => [b.x, b.x + b.width]);
      const ys = [...boxes.values()].flatMap((b) => [b.y, b.y + b.height]);
      expect(bounds).toEqual({
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      });
    }
  });

  it('applies custom gaps', () => {
    const tree = buildTree(
      [
        { id: 'r', parentId: null, orderKey: 'a0', side: null, width: 100, height: 40 },
        { id: 'a', parentId: 'r', orderKey: 'a0', side: null, width: 80, height: 20 },
        { id: 'b', parentId: 'r', orderKey: 'a1', side: null, width: 80, height: 20 },
      ],
      'r',
    );
    const logic = layoutMindMap(tree, 'LOGIC_RIGHT', { vGap: 30, levelGap: { LOGIC_RIGHT: 100 } });
    expect(logic.boxes.get('a')).toMatchObject({ x: 150, y: -35 });
    expect(logic.boxes.get('b')).toMatchObject({ x: 150, y: 15 });
    const org = layoutMindMap(tree, 'ORG_DOWN', { hGap: 10, levelGap: { ORG_DOWN: 20 } });
    expect(org.boxes.get('a')).toMatchObject({ x: -85, y: 40 });
    expect(org.boxes.get('b')).toMatchObject({ x: 5, y: 40 });
  });
});

describe('layoutMindMap: LOGIC_LEFT and TREE', () => {
  const small = buildTree(
    [
      { id: 'r', parentId: null, orderKey: 'a0', side: null, width: 100, height: 40 },
      { id: 'a', parentId: 'r', orderKey: 'a0', side: 'RIGHT', width: 80, height: 20 },
      { id: 'a1', parentId: 'a', orderKey: 'a0', side: null, width: 60, height: 20 },
      { id: 'b', parentId: 'r', orderKey: 'a1', side: 'LEFT', width: 90, height: 30 },
    ],
    'r',
  );

  it('LOGIC_LEFT mirrors LOGIC_RIGHT on x and ignores the topics’ sides', () => {
    const right = layoutMindMap(small, 'LOGIC_RIGHT');
    const left = layoutMindMap(small, 'LOGIC_LEFT');
    for (const [id, box] of right.boxes) {
      expect(left.boxes.get(id)).toEqual({ ...box, x: -(box.x + box.width), side: 'LEFT' });
    }
  });

  it('TREE stacks children below the parent, indented by 24, in order', () => {
    const { boxes } = layoutMindMap(small, 'TREE');
    expect(boxes.get('r')).toEqual({ x: -50, y: -20, width: 100, height: 40, side: 'INDENT' });
    expect(boxes.get('a')).toEqual({ x: -26, y: 32, width: 80, height: 20, side: 'INDENT' });
    expect(boxes.get('a1')).toEqual({ x: -2, y: 64, width: 60, height: 20, side: 'INDENT' });
    expect(boxes.get('b')).toEqual({ x: -26, y: 96, width: 90, height: 30, side: 'INDENT' });
  });

  it('TREE takes the indent from levelGap and the vertical gap from vGap', () => {
    const { boxes } = layoutMindMap(small, 'TREE', { vGap: 4, levelGap: { TREE: 10 } });
    expect(boxes.get('a')).toMatchObject({ x: -40, y: 24 });
    expect(boxes.get('a1')).toMatchObject({ x: -30, y: 48 });
    expect(boxes.get('b')).toMatchObject({ x: -40, y: 72 });
  });

  it('switching MAP → TREE → MAP gives deep-equal boxes and leaves the sides alone', () => {
    const nodes = randomNodes(300, 11);
    const tree = buildTree(nodes, 't0000');
    const sides = [...tree.nodes.values()].map((n) => n.side);
    const before = layoutMindMap(tree, 'MAP');
    layoutMindMap(tree, 'TREE');
    const after = layoutMindMap(tree, 'MAP');
    expect(after.boxes).toEqual(before.boxes);
    expect([...tree.nodes.values()].map((n) => n.side)).toEqual(sides);
  });
});

describe('layoutMindMap line styles', () => {
  const tree = buildTree(randomNodes(30, 12), 't0000');

  it('defaults to CURVED (cubic Bézier)', () => {
    for (const connector of layoutMindMap(tree, 'MAP').connectors) {
      expect(connector.lineStyle).toBe('CURVED');
      expect(connector.points).toHaveLength(8);
    }
  });

  it('STRAIGHT gives two points, ELBOW an orthogonal polyline', () => {
    for (const layout of LAYOUTS) {
      for (const connector of layoutMindMap(tree, layout, { lineStyle: 'STRAIGHT' }).connectors) {
        expect(connector.lineStyle).toBe('STRAIGHT');
        expect(connector.points).toHaveLength(4);
      }
      for (const connector of layoutMindMap(tree, layout, { lineStyle: 'ELBOW' }).connectors) {
        expect(connector.lineStyle).toBe('ELBOW');
        const p = connector.points;
        for (let i = 2; i < p.length; i += 2) {
          expect(p[i] === p[i - 2] || p[i + 1] === p[i - 1]).toBe(true);
        }
      }
    }
  });
});

describe('layoutMindMap shared cache', () => {
  it('after edits, a layout through the warm cache equals one from a cold cache', () => {
    const nodes = randomNodes(400, 13);
    const rootChildren = nodes.filter((n) => n.parentId === 't0000');
    const edits: Array<(list: TopicNode[]) => TopicNode[]> = [
      // resize a topic
      (list) => list.map((n) => (n.id === 't0100' ? { ...n, width: n.width + 77 } : n)),
      // reorder: move a root child to the end
      (list) => list.map((n) => (n.id === rootChildren[0]!.id ? { ...n, orderKey: 'a9' } : n)),
      // flip a root child's side
      (list) =>
        list.map((n) =>
          n.id === rootChildren[1]!.id
            ? { ...n, side: n.side === 'LEFT' ? ('RIGHT' as const) : ('LEFT' as const) }
            : n,
        ),
    ];
    for (const layout of LAYOUTS) {
      let current = nodes;
      layoutMindMap(buildTree(current, 't0000'), layout);
      for (const editFn of edits) {
        current = editFn(current);
        const tree = buildTree(current, 't0000');
        expect(layoutMindMap(tree, layout)).toEqual(
          layoutWithCache(tree, layout, {}, new ShapeCache()),
        );
      }
      // collapse a branch and expand it again
      const tree = buildTree(current, 't0000');
      const collapsed = visibleTree(tree, new Set([rootChildren[2]!.id, 't0010']));
      expect(layoutMindMap(collapsed, layout)).toEqual(
        layoutWithCache(collapsed, layout, {}, new ShapeCache()),
      );
      expect(layoutMindMap(tree, layout)).toEqual(
        layoutWithCache(tree, layout, {}, new ShapeCache()),
      );
    }
  });
});

describe('layoutMindMap stability', () => {
  it('MAP: adding a leaf under a right branch does not move any box on the left side', () => {
    const nodes = randomNodes(300, 8);
    const tree = buildTree(nodes, 't0000');
    const before = layoutMindMap(tree, 'MAP');

    const rightBranch = childrenOf(tree, 't0000').find(
      (id) => before.boxes.get(id)!.side === 'RIGHT',
    )!;
    const withLeaf = buildTree(
      [
        ...nodes,
        { id: 'new', parentId: rightBranch, orderKey: 'a2', side: null, width: 300, height: 300 },
      ],
      't0000',
    );
    const after = layoutMindMap(withLeaf, 'MAP');

    let leftBoxes = 0;
    for (const [id, box] of before.boxes) {
      if (box.side !== 'LEFT') continue;
      leftBoxes++;
      expect(after.boxes.get(id)).toEqual(box);
    }
    expect(leftBoxes).toBeGreaterThan(0);
    expect(after.boxes.get('t0000')).toEqual(before.boxes.get('t0000'));
  });

  it('LOGIC_RIGHT: a subtree keeps its shape when an unrelated branch grows', () => {
    const nodes = randomNodes(300, 9);
    const tree = buildTree(nodes, 't0000');
    const [first, second] = childrenOf(tree, 't0000');
    const before = layoutMindMap(tree, 'LOGIC_RIGHT');
    const after = layoutMindMap(
      buildTree(
        [
          ...nodes,
          { id: 'new', parentId: first!, orderKey: 'a2', side: null, width: 50, height: 300 },
        ],
        't0000',
      ),
      'LOGIC_RIGHT',
    );
    // The second branch may shift as a whole, but its internal shape is unchanged.
    const anchorBefore = before.boxes.get(second!)!;
    const anchorAfter = after.boxes.get(second!)!;
    const dx = anchorAfter.x - anchorBefore.x;
    const dy = anchorAfter.y - anchorBefore.y;
    const stack = [second!];
    while (stack.length > 0) {
      const id = stack.pop()!;
      const b = before.boxes.get(id)!;
      expect(after.boxes.get(id)).toEqual({ ...b, x: b.x + dx, y: b.y + dy });
      stack.push(...childrenOf(tree, id));
    }
  });
});

describe.skipIf(Boolean(process.env.CI_SLOW))('layoutMindMap performance', () => {
  it('relayout after one leaf insert on a 2 000-topic tree takes < 16 ms on average', () => {
    const runs = 20;
    const nodes = randomNodes(2_000, 10);
    const base = buildTree(nodes, 't0000');
    // A different leaf each run, so every relayout has its own dirty path. Trees are built outside the timing.
    const edited = Array.from({ length: runs }, (_, run) =>
      buildTree(
        [
          ...nodes,
          {
            id: `leaf${run}`,
            parentId: nodes[(run * 97) % nodes.length]!.id,
            orderKey: 'a9',
            side: null,
            width: 120,
            height: 40,
          },
        ],
        't0000',
      ),
    );

    // Warm-up: JIT and the subtree cache.
    for (let i = 0; i < 5; i++) {
      layoutMindMap(base, 'MAP');
      layoutMindMap(edited[i]!, 'MAP');
    }

    let total = 0;
    for (const tree of edited) {
      layoutMindMap(base, 'MAP');
      const start = performance.now();
      layoutMindMap(tree, 'MAP');
      total += performance.now() - start;
    }
    expect(total / runs).toBeLessThan(16);
  });
});

/**
 * Random summaries and boundaries over `nodes` (some nested or overlapping). Summary topics are extra nodes, a few
 * with children of their own.
 */
function randomStructure(
  nodes: readonly TopicNode[],
  seed: number,
): { nodes: TopicNode[]; ranges: RangeInput[] } {
  const random = prng(seed);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const tree = buildTree(nodes, 't0000');
  const parents = [...tree.nodes.keys()].filter((id) => childrenOf(tree, id).length >= 2);
  const extra: TopicNode[] = [];
  const ranges: RangeInput[] = [];
  for (let i = 0; i < Math.min(parents.length * 2, 60); i++) {
    const parentId = parents[int(0, parents.length - 1)]!;
    const siblings = childrenOf(tree, parentId);
    const start = int(0, siblings.length - 1);
    const end = int(start, Math.min(siblings.length - 1, start + 3));
    const memberIds = siblings.slice(start, end + 1);
    if (random() < 0.5) {
      ranges.push({ id: `bd${i}`, kind: 'BOUNDARY', parentTopicId: parentId, memberIds });
      continue;
    }
    const topicId = `sum${i}`;
    extra.push({
      id: topicId,
      parentId,
      orderKey: 'a0',
      side: null,
      width: int(20, 300),
      height: int(20, random() < 0.3 ? 900 : 100),
      summaryId: `s${i}`,
    });
    for (let c = 0; c < int(0, 2); c++) {
      extra.push({
        id: `${topicId}c${c}`,
        parentId: topicId,
        orderKey: `a${c}`,
        side: null,
        width: int(20, 200),
        height: int(20, 200),
      });
    }
    ranges.push({ id: `s${i}`, kind: 'SUMMARY', parentTopicId: parentId, memberIds, topicId });
  }
  return { nodes: [...nodes, ...extra], ranges };
}

/** Union of the boxes of `id` and everything below it (ordinary children and summary topics). */
function subtreeBox(tree: MindMapTree, boxes: ReadonlyMap<string, TopicBox>, id: string): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const box = boxes.get(current);
    if (!box) continue;
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
    stack.push(...childrenOf(tree, current), ...summaryTopicsOf(tree, current));
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;

/** Distance along `side` from the origin: how far out a rect reaches, and where it starts. */
function along(rect: Rect, side: TopicBox['side']): { near: number; far: number } {
  switch (side) {
    case 'RIGHT':
    case 'INDENT':
      return { near: rect.x, far: rect.x + rect.width };
    case 'LEFT':
      return { near: -(rect.x + rect.width), far: -rect.x };
    case 'DOWN':
      return { near: rect.y, far: rect.y + rect.height };
  }
}

describe('layoutMindMap with summaries and boundaries', () => {
  const cases = [
    { count: 30, seed: 21 },
    { count: 300, seed: 22 },
    { count: 300, seed: 23, tallBox: true },
  ];
  for (const layout of LAYOUTS) {
    for (const { count, seed, tallBox } of cases) {
      it(`${layout}: ${count} topics (seed ${seed}) — no overlap, brackets beyond members, boundaries contain members`, () => {
        const input = randomStructure(randomNodes(count, seed, tallBox), seed);
        const tree = buildTree(input.nodes, 't0000', { ranges: input.ranges });
        const result = layoutMindMap(tree, layout);

        expect(result.boxes.size).toBe(tree.nodes.size);
        const summaryTopics = [...tree.ranges.values()].filter((r) => r.topicId !== null).length;
        expect(summaryTopics).toBeGreaterThan(0);
        expect(result.connectors).toHaveLength(tree.nodes.size - 1 - summaryTopics);
        expect(result.connectors.some((c) => tree.nodes.get(c.to)!.summaryId)).toBe(false);
        expectNoOverlap(result);

        for (const range of tree.ranges.values()) {
          // MAP: a range over root children covers the side of its first member.
          const firstSide = result.boxes.get(range.memberIds[0]!)!.side;
          const members = range.memberIds
            .filter((id) => result.boxes.get(id)!.side === firstSide)
            .map((id) => subtreeBox(tree, result.boxes, id));
          if (range.kind === 'BOUNDARY') {
            const boundary = result.boundaries.find((b) => b.id === range.id)!;
            for (const member of members) expect(contains(boundary.rect, member)).toBe(true);
            continue;
          }
          const summaryBox = result.boxes.get(range.topicId!)!;
          for (const member of members) {
            expect(along(summaryBox, summaryBox.side).near).toBeGreaterThanOrEqual(
              along(member, summaryBox.side).far + 24 - 1e-9,
            );
          }
          expect(result.summaries.find((s) => s.id === range.id)!.bracket.length).toBeGreaterThan(
            0,
          );
        }
        expect(result.boundaries).toHaveLength(
          [...tree.ranges.values()].filter((r) => r.kind === 'BOUNDARY').length,
        );
        for (const rect of [...result.boxes.values(), ...result.boundaries.map((b) => b.rect)]) {
          expect(contains(result.bounds, rect)).toBe(true);
        }

        const again = layoutMindMap(
          buildTree(input.nodes, 't0000', { ranges: input.ranges }),
          layout,
        );
        expect(again).toEqual(result);
        expect(layoutWithCache(tree, layout, {}, new ShapeCache())).toEqual(result);
      });
    }
  }
});

describe('layoutMindMap floating topics', () => {
  const nodes: TopicNode[] = [
    ...randomNodes(200, 31),
    {
      id: 'f',
      parentId: null,
      orderKey: 'a0',
      side: null,
      width: 120,
      height: 40,
      floatingPosition: { x: 100_000, y: -50_000 },
    },
    { id: 'f1', parentId: 'f', orderKey: 'a0', side: null, width: 80, height: 30 },
    { id: 'f2', parentId: 'f', orderKey: 'a1', side: null, width: 80, height: 30 },
  ];
  const tree = buildTree(nodes, 't0000');

  for (const layout of LAYOUTS) {
    it(`${layout}: a far-away floating subtree sits at its position and never overlaps the main tree`, () => {
      const result = layoutMindMap(tree, layout);
      const box = result.boxes.get('f')!;
      expect(box.x + box.width / 2).toBeCloseTo(100_000);
      expect(box.y + box.height / 2).toBeCloseTo(-50_000);
      const direction = layout === 'ORG_DOWN' ? 'DOWN' : 'RIGHT';
      for (const id of ['f', 'f1', 'f2']) expect(result.boxes.get(id)!.side).toBe(direction);
      if (direction === 'RIGHT')
        expect(result.boxes.get('f1')!.x).toBeGreaterThan(box.x + box.width);
      else expect(result.boxes.get('f1')!.y).toBeGreaterThan(box.y + box.height);
      expectNoOverlap(result);
      // Branch connectors inside the floating subtree, none to the floating topic itself.
      expect(result.connectors.filter((c) => c.from === 'f')).toHaveLength(2);
      expect(result.connectors.some((c) => c.to === 'f')).toBe(false);
      expect(contains(result.bounds, box)).toBe(true);
    });
  }
});
