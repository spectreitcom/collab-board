import { describe, expect, it } from 'vitest';

import {
  type BranchClipboard,
  importedToEdit,
  instantiateBranches,
  type PasteTarget,
  serializeBranches,
} from './branch-clipboard.js';
import type { MindMapSource, SourceTopic } from './types.js';

function topic(
  id: string,
  parentId: string | null,
  orderKey: string,
  extra: Partial<SourceTopic> = {},
): SourceTopic {
  return {
    id,
    parentId,
    orderKey,
    side: null,
    title: id,
    note: '',
    markers: [],
    labels: [],
    hyperlink: null,
    image: null,
    style: {},
    summaryId: null,
    floatingPosition: null,
    ...extra,
  };
}

const record = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

/**
 * root → A(A1, A2, A3; Σ S over A1–A2; boundary over A2–A3), B; floating F(F1).
 * Relationships: A1 → A2 (inside A), A1 → B (leaves A).
 */
function source(): MindMapSource {
  return {
    topics: record([
      topic('root', null, 'a0'),
      topic('A', 'root', 'a0', {
        side: 'RIGHT',
        note: 'note A',
        labels: ['l1'],
        markers: ['priority-1'],
        hyperlink: 'https://example.com',
        image: { assetId: 'asset', width: 120 },
        style: { fill: '#ff0000', lineColor: '#00ff00', lineWidth: 2.5, underline: true },
      }),
      topic('A1', 'A', 'a0'),
      topic('A2', 'A', 'a1'),
      topic('A3', 'A', 'a2'),
      topic('S', 'A', 'a0', { summaryId: 'sum', title: 'Summary' }),
      topic('B', 'root', 'a1', { side: 'LEFT' }),
      topic('F', null, 'a0', { floatingPosition: { x: 300, y: -40 } }),
      topic('F1', 'F', 'a0'),
    ]),
    relationships: {
      r1: {
        id: 'r1',
        fromTopicId: 'A1',
        toTopicId: 'A2',
        label: 'inside',
        controls: [
          { dx: 1, dy: 2 },
          { dx: 3, dy: 4 },
        ],
        startArrow: 'ARROW',
        endArrow: 'NONE',
      },
      r2: {
        id: 'r2',
        fromTopicId: 'A1',
        toTopicId: 'B',
        label: 'outside',
        controls: [
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
        ],
        startArrow: 'NONE',
        endArrow: 'ARROW',
      },
    },
    boundaries: {
      bnd: { id: 'bnd', parentTopicId: 'A', memberIds: ['A2', 'A3'], title: 'Group' },
    },
    summaries: {
      sum: { id: 'sum', parentTopicId: 'A', memberIds: ['A1', 'A2'], topicId: 'S' },
    },
  };
}

const counter = (prefix: string) => {
  let i = 0;
  return () => `${prefix}${i++}`;
};

const under = (parentId: string, side: PasteTarget['side'] = null): PasteTarget => ({
  parentId,
  afterOrderKey: null,
  beforeOrderKey: null,
  side,
});

describe('serializeBranches', () => {
  it('copies a branch with its content, internal relationships and ranges', () => {
    const clip = serializeBranches(source(), ['A']);
    expect(clip).toMatchObject({ format: 'board-mindmap', version: 1, roots: ['A'] });
    expect(clip.topics.map((t) => t.id)).toEqual(['A', 'A1', 'A2', 'A3', 'S']);
    expect(clip.topics[0]).toEqual({
      id: 'A',
      parentId: null,
      title: 'A',
      note: 'note A',
      labels: ['l1'],
      markers: ['priority-1'],
      hyperlink: 'https://example.com',
      image: { assetId: 'asset', width: 120 },
      style: { fill: '#ff0000', lineColor: '#00ff00', lineWidth: 2.5, underline: true },
      summaryId: null,
      floatingPosition: null,
    });
    expect(clip.topics.find((t) => t.id === 'S')).toMatchObject({
      parentId: 'A',
      summaryId: 'sum',
    });
    expect(clip.relationships.map((r) => r.id)).toEqual(['r1']);
    expect(clip.relationships[0]).toMatchObject({
      label: 'inside',
      startArrow: 'ARROW',
      endArrow: 'NONE',
    });
    expect(clip.boundaries).toEqual([
      { id: 'bnd', parentTopicId: 'A', memberIds: ['A2', 'A3'], title: 'Group' },
    ]);
    expect(clip.summaries).toEqual([
      { id: 'sum', parentTopicId: 'A', memberIds: ['A1', 'A2'], topicId: 'S' },
    ]);
  });

  it('drops a relationship to an outside topic', () => {
    const clip = serializeBranches(source(), ['A1', 'A2']);
    expect(clip.relationships.map((r) => r.id)).toEqual(['r1']);
    expect(serializeBranches(source(), ['A1']).relationships).toEqual([]);
  });

  it('keeps only the topmost selected topics, in map order', () => {
    expect(serializeBranches(source(), ['A1', 'A']).roots).toEqual(['A']);
    expect(serializeBranches(source(), ['F', 'B', 'A3', 'A1']).roots).toEqual([
      'A1',
      'A3',
      'B',
      'F',
    ]);
  });

  it('takes ranges over selected siblings, with the paste target as their parent', () => {
    const clip = serializeBranches(source(), ['A2', 'A1']);
    expect(clip.roots).toEqual(['A1', 'A2']);
    expect(clip.summaries).toEqual([
      { id: 'sum', parentTopicId: null, memberIds: ['A1', 'A2'], topicId: 'S' },
    ]);
    expect(clip.topics.find((t) => t.id === 'S')).toMatchObject({
      parentId: null,
      summaryId: 'sum',
    });
    // The boundary also covers A3, which is not copied.
    expect(clip.boundaries).toEqual([]);
    // A selected summary topic whose summary comes along is not a root of its own.
    expect(serializeBranches(source(), ['A1', 'A2', 'S']).roots).toEqual(['A1', 'A2']);
  });

  it('copies a summary topic alone as an ordinary topic', () => {
    const clip = serializeBranches(source(), ['S']);
    expect(clip.roots).toEqual(['S']);
    expect(clip.topics).toHaveLength(1);
    expect(clip.topics[0]).toMatchObject({ parentId: null, summaryId: null, title: 'Summary' });
    expect(clip.summaries).toEqual([]);
  });

  it('keeps the position of floating roots', () => {
    const clip = serializeBranches(source(), ['F']);
    expect(clip.topics.map((t) => [t.id, t.floatingPosition])).toEqual([
      ['F', { x: 300, y: -40 }],
      ['F1', null],
    ]);
  });

  it('ignores unknown ids', () => {
    expect(serializeBranches(source(), ['nope']).roots).toEqual([]);
  });
});

describe('instantiateBranches', () => {
  it('gives fresh ids each time, remapped consistently', () => {
    const clip = serializeBranches(source(), ['A']);
    const newId = counter('n');
    const first = instantiateBranches(clip, under('B'), newId)!;
    const second = instantiateBranches(clip, under('B'), newId)!;
    const idsOf = (edit: typeof first) => [
      ...edit.add!.map((a) => a.id),
      ...edit.ranges!.add!.map((r) => r.id),
      ...edit.relationships!.add!.map((r) => r.id),
    ];
    const a = idsOf(first);
    const b = idsOf(second);
    expect(new Set([...a, ...b]).size).toBe(a.length + b.length);
    expect(a.some((id) => source().topics[id] !== undefined)).toBe(false);

    const added = new Set(first.add!.map((t) => t.id));
    for (const relationship of first.relationships!.add!) {
      expect(added.has(relationship.fromTopicId) && added.has(relationship.toTopicId)).toBe(true);
    }
    for (const range of first.ranges!.add!) {
      expect(added.has(range.parentTopicId)).toBe(true);
      expect(range.memberIds.every((id) => added.has(id))).toBe(true);
    }
    expect(first.select).toBe(first.add![0]!.id);
    expect(first.edit).toBe(false);
  });

  it('carries content, labels of ranges and relationships, and summary topics', () => {
    const edit = instantiateBranches(serializeBranches(source(), ['A']), under('B'), counter('n'))!;
    const [root, ...rest] = edit.add!;
    expect(root).toMatchObject({
      parentId: 'B',
      side: null,
      title: 'A',
      content: {
        note: 'note A',
        labels: ['l1'],
        markers: ['priority-1'],
        hyperlink: 'https://example.com',
        image: { assetId: 'asset', width: 120 },
        style: { fill: '#ff0000', lineColor: '#00ff00', lineWidth: 2.5, underline: true },
      },
    });
    expect(root!.floatingPosition).toBeUndefined();
    const summaryTopic = rest.find((t) => t.title === 'Summary')!;
    const summary = edit.ranges!.add!.find((r) => r.kind === 'SUMMARY')!;
    expect(summaryTopic).toMatchObject({ parentId: root!.id, summaryId: summary.id, side: null });
    expect(summary.topicId).toBe(summaryTopic.id);
    expect(edit.ranges!.add!.find((r) => r.kind === 'BOUNDARY')).toMatchObject({
      parentTopicId: root!.id,
      title: 'Group',
    });
    expect(edit.relationships!.add![0]).toMatchObject({
      label: 'inside',
      startArrow: 'ARROW',
      endArrow: 'NONE',
      controls: [
        { dx: 1, dy: 2 },
        { dx: 3, dy: 4 },
      ],
    });
    const children = rest.filter((t) => t.parentId === root!.id && t.summaryId === undefined);
    expect(children.map((t) => t.title)).toEqual(['A1', 'A2', 'A3']);
    const keys = children.map((t) => t.orderKey);
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(3);
  });

  it('orders the roots between the target neighbours with the target side', () => {
    const clip = serializeBranches(source(), ['A', 'B']);
    const edit = instantiateBranches(
      clip,
      { parentId: 'root', afterOrderKey: 'a1', beforeOrderKey: 'a2', side: 'LEFT' },
      counter('n'),
    )!;
    const roots = edit.add!.filter((t) => t.parentId === 'root');
    expect(roots.map((t) => t.title)).toEqual(['A', 'B']);
    for (const root of roots) {
      expect(root.orderKey > 'a1' && root.orderKey < 'a2').toBe(true);
      expect(root.side).toBe('LEFT');
    }
    expect(roots[0]!.orderKey < roots[1]!.orderKey).toBe(true);
    expect(edit.add!.filter((t) => t.parentId !== 'root').every((t) => t.side === null)).toBe(true);
  });

  it('pastes a summary over pasted siblings under the target', () => {
    const clip = serializeBranches(source(), ['A1', 'A2']);
    const edit = instantiateBranches(clip, under('root', 'RIGHT'), counter('n'))!;
    const summary = edit.ranges!.add![0]!;
    expect(summary).toMatchObject({ kind: 'SUMMARY', parentTopicId: 'root' });
    expect(edit.add!.find((t) => t.id === summary.topicId)).toMatchObject({
      parentId: 'root',
      side: 'RIGHT',
      summaryId: summary.id,
    });
    // A floating paste cannot keep it: the summary and its topic stay behind.
    const floating = instantiateBranches(
      clip,
      { ...under('root'), parentId: null, floatingPosition: { x: 0, y: 0 } },
      counter('m'),
    )!;
    expect(floating.ranges).toBeUndefined();
    expect(floating.add!.map((t) => t.title)).toEqual(['A1', 'A2']);
  });

  it('pastes floating only when the target is floating', () => {
    const clip = serializeBranches(source(), ['F', 'A']);
    const attached = instantiateBranches(clip, under('B'), counter('n'))!;
    expect(attached.add!.every((t) => t.floatingPosition === undefined)).toBe(true);
    expect(attached.add!.every((t) => t.summaryId === undefined || t.parentId !== 'B')).toBe(true);

    const floatingTarget: PasteTarget = {
      parentId: null,
      afterOrderKey: 'a5',
      beforeOrderKey: null,
      side: 'LEFT',
      floatingPosition: { x: 10, y: 20 },
    };
    const floating = instantiateBranches(
      serializeBranches(source(), ['F']),
      floatingTarget,
      () => 'x',
    )!;
    expect(floating.add![0]).toMatchObject({
      parentId: null,
      side: null,
      floatingPosition: { x: 10, y: 20 },
    });
    expect(floating.add![0]!.orderKey > 'a5').toBe(true);
    expect(
      instantiateBranches(clip, { ...floatingTarget, floatingPosition: undefined }, counter('k')),
    ).toBeNull();
  });

  it('keeps the relative positions of several floating roots', () => {
    const state = source();
    const topics = {
      ...state.topics,
      G: topic('G', null, 'a1', { floatingPosition: { x: 350, y: 60 } }),
    };
    const clip = serializeBranches({ ...state, topics }, ['F', 'G']);
    const edit = instantiateBranches(
      clip,
      {
        parentId: null,
        afterOrderKey: null,
        beforeOrderKey: null,
        side: null,
        floatingPosition: { x: 0, y: 0 },
      },
      counter('n'),
    )!;
    expect(edit.add!.filter((t) => t.parentId === null).map((t) => t.floatingPosition)).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 100 },
    ]);
  });

  it('pastes a summary topic copied alone as an ordinary topic', () => {
    const edit = instantiateBranches(serializeBranches(source(), ['S']), under('B'), counter('n'))!;
    expect(edit.add).toHaveLength(1);
    expect(edit.add![0]!.summaryId).toBeUndefined();
    expect(edit.ranges).toBeUndefined();
  });

  it('rejects another format or version', () => {
    const clip = serializeBranches(source(), ['A']);
    const other = { ...clip, format: 'board-elements' } as unknown as BranchClipboard;
    const newer = { ...clip, version: 2 } as unknown as BranchClipboard;
    expect(instantiateBranches(other, under('B'), counter('n'))).toBeNull();
    expect(instantiateBranches(newer, under('B'), counter('n'))).toBeNull();
    expect(instantiateBranches({ ...clip, roots: [] }, under('B'), counter('n'))).toBeNull();
  });

  it('ignores dangling references in a tampered clipboard', () => {
    const clip = serializeBranches(source(), ['A']);
    const tampered: BranchClipboard = {
      ...clip,
      relationships: [
        ...clip.relationships,
        { ...clip.relationships[0]!, id: 'bad', toTopicId: 'elsewhere' },
      ],
      boundaries: [{ id: 'b2', parentTopicId: 'A', memberIds: ['A1', 'ghost'], title: '' }],
      summaries: [{ id: 's2', parentTopicId: 'A', memberIds: ['A1'], topicId: 'ghost' }],
    };
    const edit = instantiateBranches(tampered, under('B'), counter('n'))!;
    expect(edit.relationships!.add).toHaveLength(1);
    expect(edit.ranges).toBeUndefined();
    // S's summary is gone, so S is not reachable any more.
    expect(edit.add!.map((t) => t.title)).toEqual(['A', 'A1', 'A2', 'A3']);
  });
});

describe('importedToEdit', () => {
  it('turns imported nodes into topics under the target', () => {
    const edit = importedToEdit(
      [
        {
          title: 'One',
          note: 'n',
          labels: ['x'],
          hyperlink: 'https://example.com',
          children: [{ title: 'One.1', children: [] }],
        },
        { title: 'Two', children: [] },
      ],
      { parentId: 'root', afterOrderKey: 'a0', beforeOrderKey: null, side: 'RIGHT' },
      counter('n'),
    )!;
    expect(edit.add!.map((t) => [t.title, t.parentId, t.side])).toEqual([
      ['One', 'root', 'RIGHT'],
      ['One.1', 'n0', null],
      ['Two', 'root', 'RIGHT'],
    ]);
    expect(edit.add![0]!.content).toEqual({
      note: 'n',
      labels: ['x'],
      markers: [],
      hyperlink: 'https://example.com',
      image: null,
      style: {},
    });
    expect(edit.add![2]!.orderKey > edit.add![0]!.orderKey).toBe(true);
    expect(edit.add![0]!.orderKey > 'a0').toBe(true);
    expect(edit).toMatchObject({ select: 'n0', edit: false });
    expect(importedToEdit([], under('root'), counter('n'))).toBeNull();
  });
});
