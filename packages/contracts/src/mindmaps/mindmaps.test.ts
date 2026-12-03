import { describe, expect, it } from 'vitest';

import {
  BackgroundPatternSchema,
  BranchColoringSchema,
  MAX_MINDMAP_OPERATIONS_PER_BATCH,
  MapFontFamilySchema,
  MapLineWidthSchema,
  MapSpacingSchema,
  MindMapLayoutSchema,
  MindMapOperationRequestSchema,
  MindMapOperationSchema,
  MindMapSettingsSchema,
  MindMapTopicSchema,
  TOPIC_TITLE_MAX_LENGTH,
  ThemeIdSchema,
  TopicBorderStyleSchema,
  TopicLabelsSchema,
  TopicMarkersSchema,
  TopicShapeSchema,
  TopicTextAlignSchema,
  markerGroupOf,
} from '../index.js';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const addTopic = (title: string) => ({
  type: 'ADD_TOPIC',
  topicId: id(1),
  payload: { parentId: id(9), orderKey: 'a0', side: null, title },
});

const request = (operations: unknown[]) => ({
  operationId: id(2),
  boardId: id(9),
  clientId: 'client-1',
  baseRevision: '0',
  operations,
});

describe('mind map contracts', () => {
  it('rejects a too long topic title', () => {
    expect(
      MindMapOperationSchema.safeParse(addTopic('x'.repeat(TOPIC_TITLE_MAX_LENGTH + 1))).success,
    ).toBe(false);
    expect(MindMapOperationSchema.safeParse(addTopic('')).success).toBe(true);
  });

  it('rejects UPDATE_TOPIC with empty changes', () => {
    const op = {
      type: 'UPDATE_TOPIC',
      topicId: id(1),
      expectedVersion: 1,
      payload: { changes: {} },
    };
    expect(MindMapOperationSchema.safeParse(op).success).toBe(false);
  });

  it('rejects unknown payload keys', () => {
    const op = addTopic('a');
    expect(
      MindMapOperationSchema.safeParse({ ...op, payload: { ...op.payload, extra: 1 } }).success,
    ).toBe(false);
  });

  it('rejects a batch over the limit', () => {
    const ops = Array.from({ length: MAX_MINDMAP_OPERATIONS_PER_BATCH + 1 }, () => addTopic('a'));
    expect(MindMapOperationRequestSchema.safeParse(request(ops)).success).toBe(false);
  });

  it('parses a batch mixing all operation types', () => {
    const existing = { topicId: id(1), expectedVersion: 1 };
    const ops = [
      addTopic('a'),
      { type: 'UPDATE_TOPIC', ...existing, payload: { changes: { title: 'b' } } },
      {
        type: 'MOVE_TOPIC',
        ...existing,
        payload: { parentId: id(9), orderKey: 'a1', side: 'LEFT' },
      },
      { type: 'DELETE_TOPIC', ...existing, payload: {} },
      { type: 'RESTORE_TOPIC', ...existing, payload: {} },
      {
        type: 'UPDATE_MAP',
        expectedVersion: 1,
        payload: { changes: { layout: 'LOGIC_RIGHT' } },
      },
    ];
    expect(MindMapOperationRequestSchema.safeParse(request(ops)).success).toBe(true);
  });

  it('parses a topic snapshot', () => {
    const topic = {
      id: id(1),
      boardId: id(9),
      parentId: null,
      orderKey: 'a0',
      side: null,
      title: '',
      version: 1,
      createdBy: id(3),
      updatedBy: id(3),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
    };
    expect(MindMapTopicSchema.safeParse(topic).success).toBe(true);
  });

  it('knows all layouts', () => {
    expect(MindMapLayoutSchema.parse('TREE')).toBe('TREE');
    expect(MindMapLayoutSchema.parse('LOGIC_LEFT')).toBe('LOGIC_LEFT');
    expect(() => MindMapLayoutSchema.parse('RADIAL')).toThrow();
  });
});

describe('mind map content contracts', () => {
  const mm1Topic = {
    id: id(1),
    boardId: id(9),
    parentId: id(9),
    orderKey: 'a0',
    side: null,
    title: '',
    version: 1,
    createdBy: id(3),
    updatedBy: id(3),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    deletedAt: null,
  };
  const updateTopic = (changes: unknown) => ({
    type: 'UPDATE_TOPIC',
    topicId: id(1),
    expectedVersion: 1,
    payload: { changes },
  });

  it('fills defaults for MM1-shaped topics and settings', () => {
    expect(MindMapTopicSchema.parse(mm1Topic)).toMatchObject({
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
    });
    expect(MindMapSettingsSchema.parse({ layout: 'MAP', version: 1 })).toEqual({
      layout: 'MAP',
      theme: 'default',
      branchColoring: 'NONE',
      lineStyle: 'CURVED',
      spacing: 'NORMAL',
      lineWidth: 'NORMAL',
      taperedBranches: false,
      fontFamily: 'SANS',
      backgroundPattern: 'NONE',
      version: 1,
    });
  });

  it('allows one marker per group only', () => {
    expect(TopicMarkersSchema.safeParse(['priority-1', 'flag-red']).success).toBe(true);
    expect(TopicMarkersSchema.safeParse(['priority-1', 'priority-2']).success).toBe(false);
    expect(markerGroupOf('task-50')).toBe('task');
  });

  it('validates labels', () => {
    const labels = (n: number): string[] => Array.from({ length: n }, (_, i) => `l${i}`);
    expect(TopicLabelsSchema.safeParse(labels(10)).success).toBe(true);
    expect(TopicLabelsSchema.safeParse(labels(11)).success).toBe(false);
    expect(TopicLabelsSchema.safeParse(['A', 'a']).success).toBe(false);
    expect(TopicLabelsSchema.safeParse(['']).success).toBe(false);
    expect(TopicLabelsSchema.safeParse(['x'.repeat(50)]).success).toBe(true);
    expect(TopicLabelsSchema.safeParse(['x'.repeat(51)]).success).toBe(false);
  });

  it('validates hyperlink, image and style', () => {
    const parse = (patch: Record<string, unknown>): boolean =>
      MindMapTopicSchema.safeParse({ ...mm1Topic, ...patch }).success;
    expect(parse({ hyperlink: 'https://example.com' })).toBe(true);
    expect(parse({ hyperlink: 'javascript:alert(1)' })).toBe(false);
    expect(parse({ image: { assetId: id(5), width: 200 } })).toBe(true);
    expect(parse({ image: { assetId: id(5), width: 0 } })).toBe(false);
    expect(parse({ style: { fontSize: 48, bold: true, fill: '#ff0000' } })).toBe(true);
    expect(parse({ style: { fontSize: 49 } })).toBe(false);
    expect(parse({ style: { fontSize: 9 } })).toBe(false);
    expect(parse({ style: { fontSize: 10 } })).toBe(true);
    expect(parse({ style: { fill: null, borderColor: null, textColor: null } })).toBe(true);
    expect(parse({ style: { fill: '#ff000080' } })).toBe(false);
    expect(parse({ style: { fill: 'transparent' } })).toBe(false);
    expect(parse({ image: { assetId: id(5), width: 800 } })).toBe(true);
    expect(parse({ image: { assetId: id(5), width: 801 } })).toBe(false);
    expect(parse({ style: { unknown: 1 } })).toBe(false);
  });

  it('accepts content changes in UPDATE_TOPIC', () => {
    const changes = {
      note: 'hi',
      markers: ['star-red'],
      labels: ['x'],
      hyperlink: null,
      image: null,
      style: { italic: true },
    };
    expect(MindMapOperationSchema.safeParse(updateTopic(changes)).success).toBe(true);
    expect(
      MindMapOperationSchema.safeParse(updateTopic({ markers: ['flag-red', 'flag-blue'] })).success,
    ).toBe(false);
  });

  it('accepts appearance changes in UPDATE_MAP', () => {
    const op = (changes: unknown) => ({
      type: 'UPDATE_MAP',
      expectedVersion: 1,
      payload: { changes },
    });
    expect(MindMapOperationSchema.safeParse(op({ theme: 'dark' })).success).toBe(true);
    expect(
      MindMapOperationSchema.safeParse(op({ branchColoring: 'RAINBOW', lineStyle: 'ELBOW' }))
        .success,
    ).toBe(true);
    expect(MindMapOperationSchema.safeParse(op({ theme: 'neon' })).success).toBe(false);
  });

  it('parses every new style enum value', () => {
    const all: [{ safeParse: (v: unknown) => { success: boolean } }, string[]][] = [
      [ThemeIdSchema, ['pastel', 'midnight', 'graphite', 'forest', 'ocean', 'sunset', 'contrast']],
      [BranchColoringSchema, ['MONO', 'LEVEL', 'RAINBOW_FILL']],
      [TopicShapeSchema, ['DIAMOND', 'HEXAGON', 'CAPSULE', 'PARALLELOGRAM', 'CLOUD']],
      [MapSpacingSchema, ['COMPACT', 'NORMAL', 'SPACIOUS']],
      [MapLineWidthSchema, ['THIN', 'NORMAL', 'THICK']],
      [MapFontFamilySchema, ['SANS', 'SERIF', 'MONO', 'HANDWRITTEN']],
      [BackgroundPatternSchema, ['NONE', 'DOTS', 'GRID']],
      [TopicBorderStyleSchema, ['SOLID', 'DASHED', 'DOTTED']],
      [TopicTextAlignSchema, ['LEFT', 'CENTER', 'RIGHT']],
    ];
    for (const [schema, values] of all) {
      for (const value of values) expect(schema.safeParse(value).success).toBe(true);
      expect(schema.safeParse('nope').success).toBe(false);
    }
  });

  it('validates the new topic style fields', () => {
    const parse = (style: Record<string, unknown>): boolean =>
      MindMapTopicSchema.safeParse({ ...mm1Topic, style }).success;
    expect(
      parse({
        borderWidth: 8,
        borderStyle: 'DASHED',
        textAlign: 'RIGHT',
        underline: true,
        strikethrough: false,
        lineColor: '#112233',
        lineWidth: 0.5,
      }),
    ).toBe(true);
    expect(parse({ borderWidth: 0, lineColor: null, lineWidth: null })).toBe(true);
    expect(parse({ lineWidth: 12 })).toBe(true);
    expect(parse({ lineWidth: 1.5 })).toBe(true);
    expect(parse({ borderWidth: 9 })).toBe(false);
    expect(parse({ lineWidth: 0.3 })).toBe(false);
    expect(parse({ lineWidth: 0.75 })).toBe(false);
    expect(parse({ lineWidth: 13 })).toBe(false);
    expect(parse({ lineColor: 'red' })).toBe(false);
  });

  it('accepts new appearance keys in UPDATE_MAP', () => {
    const op = {
      type: 'UPDATE_MAP',
      expectedVersion: 1,
      payload: { changes: { spacing: 'COMPACT' } },
    };
    expect(MindMapOperationSchema.safeParse(op).success).toBe(true);
  });
});
