import type { MindMapTopic } from '@board/contracts';
import type { TreeEdit } from '@board/mindmap-engine';
import { describe, expect, it } from 'vitest';

import { BOARD, boundary, relationship, summary, topic } from '../test-fixtures';
import {
  type ClipboardMapState,
  duplicateBranches,
  MINDMAP_CLIPBOARD_MIME,
  readPaste,
  writeBranches,
} from './mindmap-clipboard';

/** A minimal `DataTransfer` (jsdom has none). */
function transfer(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getData: (type: string) => data.get(type) ?? '',
    setData: (type: string, value: string) => void data.set(type, value),
  };
}

let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

function mapState(
  boardId: string,
  list: MindMapTopic[],
  structure: Partial<Omit<ClipboardMapState, 'topics' | 'boardId'>> = {},
): ClipboardMapState {
  const root = { ...topic(boardId, null, 'a0', { title: 'Central' }), boardId };
  return {
    boardId,
    topics: Object.fromEntries([root, ...list].map((t) => [t.id, t])),
    relationships: {},
    boundaries: {},
    summaries: {},
    ...structure,
  };
}

/** Map A: Central → Alpha (A1 with a note and labels, A2), Beta; A1 → A2 relationship; boundary over A1..A2. */
const mapA = () =>
  mapState(
    BOARD,
    [
      topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
      topic('a1', 'a', 'a0', {
        title: 'A1',
        note: 'Note of A1',
        labels: ['one', 'two'],
        markers: ['priority-1'],
        hyperlink: 'https://example.com/',
        style: { fill: '#ff0000', bold: true },
        image: { assetId: '11111111-1111-4111-8111-111111111111', width: 120 },
      }),
      topic('a2', 'a', 'a1', { title: 'A2' }),
      topic('b', BOARD, 'a1', { side: 'LEFT', title: 'Beta' }),
    ],
    {
      relationships: {
        r: relationship('r', 'a1', 'a2', {
          label: 'depends',
          startArrow: 'ARROW',
          endArrow: 'NONE',
        }),
        out: relationship('out', 'a1', 'b'),
      },
      boundaries: { g: boundary('g', 'a', ['a1', 'a2'], { title: 'Group' }) },
    },
  );

const OTHER = '22222222-2222-4222-8222-222222222222';
const mapB = () =>
  mapState(OTHER, [
    { ...topic('x', OTHER, 'a0', { side: 'RIGHT', title: 'X' }), boardId: OTHER },
    { ...topic('x1', 'x', 'a0', { title: 'X1' }), boardId: OTHER },
  ]);

const isEdit = (result: unknown): result is TreeEdit =>
  result !== null && typeof result === 'object' && 'select' in result;

function edit(result: ReturnType<typeof readPaste>): TreeEdit {
  const found = isEdit(result) ? result : result && 'edit' in result ? result.edit : null;
  if (!found) throw new Error(`Expected an edit, got ${JSON.stringify(result)}`);
  return found;
}

/** The notice of a paste that went through (`null`: nothing was left out). */
const noticeOf = (result: ReturnType<typeof readPaste>): string | null =>
  result && 'notice' in result ? result.notice : null;

const IMAGES = 'Images were not copied: they belong to another board.';
const SHORTENED =
  'Some pasted text, labels, markers, links or styles did not fit the limits and were shortened or left out.';
const LARGE_RANGES = 'Boundaries and summaries over more than 500 topics were left out.';

describe('writeBranches', () => {
  it('writes the mind map JSON and the Markdown of the copied branches', () => {
    const data = transfer();
    expect(writeBranches(data, mapA(), ['a'])).toBe(true);
    const json = JSON.parse(data.getData(MINDMAP_CLIPBOARD_MIME)) as Record<string, unknown>;
    expect(json).toMatchObject({ format: 'board-mindmap', version: 1, roots: ['a'] });
    expect(data.getData('text/plain')).toContain('# Alpha');
    expect(data.getData('text/plain')).toContain('A1');
  });

  it('writes nothing without copied topics', () => {
    const data = transfer();
    expect(writeBranches(data, mapA(), ['missing'])).toBe(false);
    expect(data.data.size).toBe(0);
  });
});

describe('readPaste', () => {
  it('pastes the JSON of map A into map B with new ids, under the selected topic, appended last', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a']);
    const result = edit(readPaste(data, mapB(), 'x', uuid));

    const adds = result.add ?? [];
    expect(adds).toHaveLength(3);
    const old = new Set(['a', 'a1', 'a2', 'b', 'r', 'g']);
    for (const add of adds) expect(old.has(add.id)).toBe(false);
    const [root, a1, a2] = adds;
    expect(root).toMatchObject({ parentId: 'x', title: 'Alpha', side: null });
    expect(root!.orderKey > 'a0').toBe(true); // after X1
    expect(a1).toMatchObject({ parentId: root!.id, title: 'A1' });
    expect(a2).toMatchObject({ parentId: root!.id, title: 'A2' });
    expect(result.select).toBe(root!.id);

    // Internal relationship and boundary come along; the one to Beta (outside the branch) does not.
    expect(result.relationships?.add).toEqual([
      expect.objectContaining({
        fromTopicId: a1!.id,
        toTopicId: a2!.id,
        label: 'depends',
        startArrow: 'ARROW',
        endArrow: 'NONE',
      }),
    ]);
    expect(result.ranges?.add).toEqual([
      expect.objectContaining({
        kind: 'BOUNDARY',
        parentTopicId: root!.id,
        memberIds: [a1!.id, a2!.id],
        title: 'Group',
      }),
    ]);
  });

  it('gives two independent copies when pasted twice', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a']);
    const first = edit(readPaste(data, mapB(), 'x', uuid));
    const second = edit(readPaste(data, mapB(), 'x', uuid));
    const idsOf = (e: TreeEdit) => [
      ...(e.add ?? []).map((a) => a.id),
      ...(e.ranges?.add ?? []).map((r) => r.id),
      ...(e.relationships?.add ?? []).map((r) => r.id),
    ];
    const overlap = idsOf(first).filter((id) => idsOf(second).includes(id));
    expect(overlap).toEqual([]);
  });

  it('keeps the content of copied topics on the same map', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a1']);
    const result = readPaste(data, mapA(), 'b', uuid);
    expect(noticeOf(result)).toBeNull();
    const [a1] = edit(result).add ?? [];
    expect(a1?.content).toEqual({
      note: 'Note of A1',
      labels: ['one', 'two'],
      markers: ['priority-1'],
      hyperlink: 'https://example.com/',
      style: { fill: '#ff0000', bold: true },
      image: { assetId: '11111111-1111-4111-8111-111111111111', width: 120 },
    });
  });

  it('leaves out images copied from another map (their assets belong to that board)', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a1']);
    const result = readPaste(data, mapB(), 'x', uuid);
    const [a1] = edit(result).add ?? [];
    expect(a1?.content?.image).toBeNull();
    expect(a1?.content?.note).toBe('Note of A1');
    expect(noticeOf(result)).toBe(IMAGES);
  });

  it('gives no image notice for a cross-map paste without images', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a2']);
    expect(noticeOf(readPaste(data, mapB(), 'x', uuid))).toBeNull();
  });

  it('continues an over-long pasted line in the note instead of dropping it', () => {
    const line = `${'a'.repeat(1999)}bcd`;
    const result = readPaste(transfer({ 'text/plain': line }), mapB(), 'x', uuid);
    const [add] = edit(result).add ?? [];
    expect(add!.title).toBe(`${'a'.repeat(1999)}b`);
    expect(add!.content?.note).toBe('cd');
    expect(noticeOf(result)).toBeNull();
  });

  it('says so when a pasted link is not kept', () => {
    const result = readPaste(
      transfer({
        'text/plain':
          '[Site](https://example.com/a)\n[Other](https://' + 'x'.repeat(2100) + '.com)',
      }),
      mapB(),
      'x',
      uuid,
    );
    const adds = edit(result).add ?? [];
    expect(adds[0]!.content?.hyperlink).toBe('https://example.com/a');
    expect(adds[1]!.content?.hyperlink).toBeNull();
    expect(noticeOf(result)).toBe(SHORTENED);
  });

  it('leaves out boundaries and summaries over more than 500 topics, with a notice', () => {
    const members = Array.from({ length: 501 }, (_, i) => ({
      id: `m${i}`,
      parentId: 'p',
      title: `M${i}`,
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
      summaryId: null,
      floatingPosition: null,
    }));
    const clip = {
      format: 'board-mindmap',
      version: 1,
      roots: ['p'],
      topics: [
        { ...members[0]!, id: 'p', parentId: null, title: 'P' },
        ...members,
        { ...members[0]!, id: 's', title: 'Sum', summaryId: 'sum' },
        { ...members[0]!, id: 's1', parentId: 's', title: 'Under sum' },
      ],
      relationships: [
        {
          id: 'r',
          fromTopicId: 's1',
          toTopicId: 'm0',
          label: '',
          controls: [
            { dx: 0, dy: 0 },
            { dx: 0, dy: 0 },
          ],
          startArrow: 'NONE',
          endArrow: 'ARROW',
        },
      ],
      boundaries: [
        { id: 'g', parentTopicId: 'p', memberIds: members.map((m) => m.id), title: 'Big' },
        { id: 'g2', parentTopicId: 'p', memberIds: ['m0'], title: 'Small' },
      ],
      summaries: [
        { id: 'sum', parentTopicId: 'p', memberIds: members.map((m) => m.id), topicId: 's' },
      ],
    };
    const result = readPaste(
      transfer({ [MINDMAP_CLIPBOARD_MIME]: JSON.stringify(clip) }),
      mapB(),
      'x',
      uuid,
    );
    const pasted = edit(result);
    expect(pasted.ranges?.add?.map((r) => r.title)).toEqual(['Small']);
    const titles = (pasted.add ?? []).map((a) => a.title);
    expect(titles).toHaveLength(502); // P and its 501 members; the summary topic and its child go
    expect(titles).not.toContain('Sum');
    expect(titles).not.toContain('Under sum');
    expect(pasted.relationships?.add ?? []).toEqual([]);
    expect(noticeOf(result)).toBe(LARGE_RANGES);
  });

  it('pastes under the root when nothing is selected, on the lighter side', () => {
    const data = transfer({ 'text/plain': 'Hello' });
    const [add] = edit(readPaste(data, mapB(), null, uuid)).add ?? [];
    expect(add).toMatchObject({ parentId: OTHER, title: 'Hello', side: 'LEFT' });
  });

  it('pastes a single line of text as one child topic', () => {
    const result = edit(readPaste(transfer({ 'text/plain': 'Just one line' }), mapB(), 'x1', uuid));
    expect(result.add).toHaveLength(1);
    expect(result.add![0]).toMatchObject({ parentId: 'x1', title: 'Just one line' });
  });

  it('refuses more than 2 000 topics with the notice and changes nothing', () => {
    const text = Array.from({ length: 2001 }, (_, i) => `Line ${i}`).join('\n');
    expect(readPaste(transfer({ 'text/plain': text }), mapB(), 'x', uuid)).toEqual({
      error: 'Too many topics to paste (2001). The limit is 2000.',
    });
  });

  it('refuses more topics than the map has room for', () => {
    const state = mapB();
    const filler = Object.fromEntries(
      Array.from({ length: 9_995 }, (_, i) => [`f${i}`, topic(`f${i}`, 'x1', `a${i}`)]),
    );
    const full = { ...state, topics: { ...state.topics, ...filler } };
    const text = Array.from({ length: 4 }, (_, i) => `Line ${i}`).join('\n');
    // 9 998 live topics: room for 2.
    expect(readPaste(transfer({ 'text/plain': text }), full, 'x', uuid)).toEqual({
      error: 'Too many topics to paste (4). The limit is 2.',
    });
  });

  it('ignores whiteboard JSON and falls back to the text', () => {
    const data = transfer({
      'web application/x-board-elements': '{"kind":"board-elements","version":1}',
      'text/plain': 'From the whiteboard',
    });
    const result = edit(readPaste(data, mapB(), 'x', uuid));
    expect(result.add?.map((a) => a.title)).toEqual(['From the whiteboard']);
  });

  it('falls back to the text when the mind map JSON is malformed', () => {
    const data = transfer({
      [MINDMAP_CLIPBOARD_MIME]: '{"format":"board-mindmap"',
      'text/plain': 'T',
    });
    expect(edit(readPaste(data, mapB(), 'x', uuid)).add?.map((a) => a.title)).toEqual(['T']);
  });

  it('gives null for blank text and no mind map JSON (images and files are not pasted)', () => {
    expect(readPaste(transfer({ 'text/plain': '  \n\t\n' }), mapB(), 'x', uuid)).toBeNull();
    expect(readPaste(transfer({ 'image/png': 'binary' }), mapB(), 'x', uuid)).toBeNull();
  });

  it('turns a messy document outline into a sensible tree without dropping lines', () => {
    const text = [
      '    Deep first line',
      'Top',
      '\t- tab child',
      '  * star child',
      '',
      '    • bullet grandchild',
      '1. numbered',
      '   2. numbered child',
    ].join('\n');
    const adds = edit(readPaste(transfer({ 'text/plain': text }), mapB(), 'x', uuid)).add ?? [];
    const titles = adds.map((a) => a.title);
    expect(titles).toEqual([
      'Deep first line',
      'Top',
      'tab child',
      'star child',
      'bullet grandchild',
      'numbered',
      'numbered child',
    ]);
    const byTitle = new Map(adds.map((a) => [a.title, a]));
    const parentTitle = (title: string) =>
      adds.find((a) => a.id === byTitle.get(title)!.parentId)?.title ?? null;
    expect(parentTitle('Deep first line')).toBeNull(); // a pasted root (under X)
    expect(parentTitle('Top')).toBeNull();
    expect(parentTitle('tab child')).toBe('Top');
    expect(parentTitle('star child')).toBe('Top');
    expect(parentTitle('bullet grandchild')).toBe('star child');
    expect(parentTitle('numbered child')).toBe('numbered');
  });

  it('pastes 500 lines of a document in one edit', () => {
    const text = Array.from({ length: 500 }, (_, i) =>
      i % 5 === 0 ? `Section ${i}` : `${i % 2 ? '\t' : '  '}- item ${i}`,
    ).join('\n');
    expect(edit(readPaste(transfer({ 'text/plain': text }), mapB(), 'x', uuid)).add).toHaveLength(
      500,
    );
  });

  it('fits pasted content into the contract limits', () => {
    const long = (n: number) => 'x'.repeat(n);
    const clip = {
      format: 'board-mindmap',
      version: 1,
      roots: ['t'],
      topics: [
        {
          id: 't',
          parentId: null,
          title: 'y'.repeat(2500),
          note: long(25_000),
          markers: ['priority-1', 'priority-2', 'not-a-marker'],
          labels: [' a ', 'A', '', long(60), ...Array.from({ length: 12 }, (_, i) => `l${i}`)],
          hyperlink: 'javascript:alert(1)',
          image: { assetId: 'not-a-uuid', width: 5 },
          style: { fill: 'red', bold: true, fontSize: 99 },
          summaryId: null,
          floatingPosition: null,
        },
        {
          id: 'u',
          parentId: 't',
          title: 'u',
          note: '',
          markers: [],
          labels: [],
          hyperlink: null,
          image: null,
          style: {},
          summaryId: null,
          floatingPosition: null,
        },
      ],
      relationships: [
        {
          id: 'r',
          fromTopicId: 't',
          toTopicId: 'u',
          label: long(300),
          controls: [
            { dx: 1, dy: 2 },
            { dx: 3, dy: 4 },
          ],
          startArrow: 'BIG',
          endArrow: 'NONE',
        },
      ],
      boundaries: [{ id: 'g', parentTopicId: 't', memberIds: ['u'], title: long(300) }],
      summaries: [],
    };
    const data = transfer({ [MINDMAP_CLIPBOARD_MIME]: JSON.stringify(clip) });
    const result = edit(readPaste(data, mapB(), 'x', uuid));
    const [t] = result.add ?? [];
    expect(t!.title).toBe('y'.repeat(2000));
    // No `boardId` in this clipboard: its image counts as another board's.
    expect(noticeOf(readPaste(data, mapB(), 'x', uuid))).toBe(`${IMAGES} ${SHORTENED}`);
    expect(t!.content).toEqual({
      note: `${'y'.repeat(500)}\n\n${long(25_000)}`.slice(0, 20_000),
      markers: ['priority-1'],
      labels: ['a', long(50), 'l0', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'],
      hyperlink: null,
      image: null,
      style: { bold: true },
    });
    expect(result.relationships?.add?.[0]).toMatchObject({
      label: long(200),
      startArrow: 'NONE',
      endArrow: 'NONE',
    });
    expect(result.ranges?.add?.[0]).toMatchObject({ title: long(200) });
  });

  it('refuses relationships beyond the per-map limit', () => {
    const data = transfer();
    writeBranches(data, mapA(), ['a']);
    const state = mapB();
    const many = Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => [`r${i}`, relationship(`r${i}`, 'x', 'x1')]),
    );
    expect(readPaste(data, { ...state, relationships: many }, 'x', uuid)).toEqual({
      error: 'Too many relationships to paste (1). The limit is 0.',
    });
  });

  it('uses the branches copied in this tab when only their Markdown reached the clipboard', () => {
    const written = transfer();
    writeBranches(written, mapA(), ['a']);
    // E.g. the context menu read the system clipboard as text only.
    const textOnly = transfer({ 'text/plain': written.getData('text/plain') });
    const result = edit(readPaste(textOnly, mapB(), 'x', uuid));
    expect(result.relationships?.add).toHaveLength(1);
    expect(result.ranges?.add).toHaveLength(1);
  });
});

describe('duplicateBranches', () => {
  it('pastes a copy right after the original among its siblings', () => {
    const state = mapA();
    const result = duplicateBranches(state, ['a1'], 'a1', uuid);
    if (!result || 'error' in result) throw new Error('expected an edit');
    const [copy] = result.edit.add ?? [];
    expect(copy).toMatchObject({ parentId: 'a', title: 'A1' });
    expect(copy!.orderKey > 'a0' && copy!.orderKey < 'a1').toBe(true);
    expect(copy!.content?.image).toEqual(state.topics.a1!.image); // same map: the image stays
    expect(result.notice).toBeNull();
  });

  it('refuses to duplicate the central topic', () => {
    expect(duplicateBranches(mapA(), [BOARD], BOARD, uuid)).toBeNull();
  });

  it('duplicates a floating topic next to it', () => {
    const state = mapState(BOARD, [
      topic('f', null, 'a0', { title: 'Loose', floatingPosition: { x: 100, y: 200 } }),
    ]);
    const result = duplicateBranches(state, ['f'], 'f', uuid);
    if (!result || 'error' in result) throw new Error('expected an edit');
    expect(result.edit.add?.[0]).toMatchObject({
      parentId: null,
      floatingPosition: { x: 140, y: 240 },
    });
  });

  it('keeps a summary over duplicated roots as an extra floating topic (it cannot be floating)', () => {
    const state = mapState(
      BOARD,
      [
        topic('a', BOARD, 'a0', { side: 'RIGHT' }),
        topic('a1', 'a', 'a0'),
        topic('a2', 'a', 'a1'),
        topic('s', 'a', 'a2', { title: 'Sum', summaryId: 'sum' }),
        topic('f', null, 'a0', { title: 'Loose', floatingPosition: { x: 0, y: 300 } }),
      ],
      {
        summaries: { sum: summary('sum', 'a', ['a1', 'a2'], 's') },
        boundaries: { g: boundary('g', 'a', ['a1', 'a2']) },
      },
    );
    // The primary is floating, so the duplicate is floating too.
    const result = duplicateBranches(state, ['a1', 'a2', 'f'], 'f', uuid);
    if (!result || 'error' in result) throw new Error('expected an edit');
    const titles = (result.edit.add ?? []).map((a) => a.title);
    expect(titles).toContain('Sum');
    expect(result.edit.add?.every((a) => a.parentId === null && !a.summaryId)).toBe(true);
    expect(result.edit.ranges).toBeUndefined();
    expect(result.notice).toBe(
      'Boundaries and summaries need a parent topic: they were left out of the floating copy.',
    );
    expect(Object.keys(result)).toEqual(['edit', 'notice']);
  });
});
