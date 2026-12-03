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
  MAX_RANGE_MEMBERS,
  MAX_RELATIONSHIPS_PER_MAP,
  MindMapBoundarySchema,
  MindMapConflictSchema,
  MindMapRelationshipSchema,
  MindMapSettingsSchema,
  MindMapSnapshotSchema,
  MindMapSummarySchema,
  MindMapTopicSchema,
  MindMapOperationResultSchema,
  CommittedMindMapOperationSchema,
  RELATIONSHIP_LABEL_MAX_LENGTH,
  TOPIC_TITLE_MAX_LENGTH,
  ThemeIdSchema,
  TopicBorderStyleSchema,
  TopicResolutionSchema,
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
      id: id(9),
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

describe('mind map structure contracts', () => {
  const now = new Date().toISOString();
  const topic = {
    id: id(1),
    boardId: id(9),
    parentId: id(9),
    orderKey: 'a0',
    side: null,
    title: '',
    version: 1,
    createdBy: id(3),
    updatedBy: id(3),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const audit = { version: 1, createdAt: now, updatedAt: now, deletedAt: null };
  const relationship = {
    id: id(20),
    boardId: id(9),
    fromTopicId: id(1),
    toTopicId: id(2),
    controls: [
      { dx: 10, dy: -20 },
      { dx: -10, dy: 20 },
    ],
    ...audit,
  };
  const existing = { expectedVersion: 1 };

  it('applies relationship defaults and rejects self and long labels', () => {
    expect(MindMapRelationshipSchema.parse(relationship)).toMatchObject({
      label: '',
      startArrow: 'NONE',
      endArrow: 'ARROW',
    });
    expect(MindMapRelationshipSchema.safeParse({ ...relationship, toTopicId: id(1) }).success).toBe(
      false,
    );
    expect(
      MindMapRelationshipSchema.safeParse({
        ...relationship,
        label: 'x'.repeat(RELATIONSHIP_LABEL_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(MAX_RELATIONSHIPS_PER_MAP).toBe(1000);
  });

  it('rejects non-finite control offsets', () => {
    const controls = [
      { dx: Number.POSITIVE_INFINITY, dy: 0 },
      { dx: 0, dy: 0 },
    ];
    expect(MindMapRelationshipSchema.safeParse({ ...relationship, controls }).success).toBe(false);
  });

  it('validates floating topics: position iff parentless non-root', () => {
    const parse = (patch: Record<string, unknown>): boolean =>
      MindMapTopicSchema.safeParse({ ...topic, ...patch }).success;
    expect(MindMapTopicSchema.parse(topic)).toMatchObject({
      summaryId: null,
      floatingPosition: null,
    });
    expect(parse({ floatingPosition: { x: 1, y: 2 } })).toBe(false);
    expect(parse({ parentId: null, floatingPosition: { x: 1, y: 2 } })).toBe(true);
    expect(parse({ parentId: null })).toBe(false);
    expect(parse({ id: id(9), parentId: null })).toBe(true);
    expect(parse({ id: id(9), parentId: null, floatingPosition: { x: 1, y: 2 } })).toBe(false);
    expect(parse({ parentId: null, floatingPosition: { x: Number.NaN, y: 2 } })).toBe(false);
    expect(parse({ summaryId: id(30) })).toBe(true);
  });

  it('bounds range members 1..500', () => {
    const members = (n: number): string[] => Array.from({ length: n }, (_, i) => id(100 + i));
    const boundary = { id: id(21), boardId: id(9), parentTopicId: id(1), ...audit };
    expect(MindMapBoundarySchema.safeParse({ ...boundary, memberIds: members(0) }).success).toBe(
      false,
    );
    expect(MindMapBoundarySchema.parse({ ...boundary, memberIds: members(1) }).title).toBe('');
    expect(
      MindMapBoundarySchema.safeParse({ ...boundary, memberIds: members(MAX_RANGE_MEMBERS) })
        .success,
    ).toBe(true);
    expect(
      MindMapBoundarySchema.safeParse({ ...boundary, memberIds: members(MAX_RANGE_MEMBERS + 1) })
        .success,
    ).toBe(false);
    expect(
      MindMapSummarySchema.safeParse({
        id: id(22),
        boardId: id(9),
        parentTopicId: id(1),
        memberIds: members(2),
        topicId: id(23),
        ...audit,
      }).success,
    ).toBe(true);
  });

  it('parses an MM2 snapshot, result and committed operation without the new arrays', () => {
    const snapshot = MindMapSnapshotSchema.parse({
      boardId: id(9),
      revision: '3',
      settings: { layout: 'MAP', version: 1 },
      topics: [],
    });
    expect(snapshot).toMatchObject({ relationships: [], boundaries: [], summaries: [] });
    const result = MindMapOperationResultSchema.parse({
      operationId: id(2),
      revision: '4',
      topics: [],
      settings: null,
      resolutions: [],
      duplicate: false,
    });
    expect(result).toMatchObject({ relationships: [], boundaries: [], summaries: [] });
    const committed = CommittedMindMapOperationSchema.parse({
      operationId: id(2),
      revision: '4',
      actorId: id(3),
      clientId: 'client-1',
      operations: [],
      topics: [],
      settings: null,
      createdAt: now,
    });
    expect(committed).toMatchObject({ relationships: [], boundaries: [], summaries: [] });
  });

  it('parses all structure operations', () => {
    const ops = [
      {
        type: 'ADD_RELATIONSHIP',
        relationshipId: id(20),
        payload: {
          fromTopicId: id(1),
          toTopicId: id(2),
          label: 'x',
          controls: [
            { dx: 1, dy: 2 },
            { dx: 3, dy: 4 },
          ],
          startArrow: 'NONE',
          endArrow: 'ARROW',
        },
      },
      {
        type: 'UPDATE_RELATIONSHIP',
        relationshipId: id(20),
        ...existing,
        payload: { changes: { label: 'y', endArrow: 'NONE' } },
      },
      { type: 'DELETE_RELATIONSHIP', relationshipId: id(20), ...existing, payload: {} },
      { type: 'RESTORE_RELATIONSHIP', relationshipId: id(20), ...existing, payload: {} },
      {
        type: 'ADD_BOUNDARY',
        boundaryId: id(21),
        payload: { parentTopicId: id(1), memberIds: [id(2)], title: '' },
      },
      {
        type: 'UPDATE_BOUNDARY',
        boundaryId: id(21),
        ...existing,
        payload: { changes: { title: 't', memberIds: [id(2), id(3)] } },
      },
      { type: 'DELETE_BOUNDARY', boundaryId: id(21), ...existing, payload: {} },
      { type: 'RESTORE_BOUNDARY', boundaryId: id(21), ...existing, payload: {} },
      {
        type: 'ADD_SUMMARY',
        summaryId: id(22),
        payload: { parentTopicId: id(1), memberIds: [id(2)], topicId: id(23), title: 's' },
      },
      {
        type: 'UPDATE_SUMMARY',
        summaryId: id(22),
        ...existing,
        payload: { changes: { memberIds: [id(2), id(3)] } },
      },
      { type: 'DELETE_SUMMARY', summaryId: id(22), ...existing, payload: {} },
      { type: 'RESTORE_SUMMARY', summaryId: id(22), ...existing, payload: {} },
    ];
    for (const op of ops) {
      expect(MindMapOperationSchema.safeParse(op).success, op.type).toBe(true);
    }
    expect(MindMapOperationRequestSchema.safeParse(request(ops)).success).toBe(true);
  });

  it('rejects invalid structure operations', () => {
    const add = {
      type: 'ADD_BOUNDARY',
      boundaryId: id(21),
      payload: { parentTopicId: id(1), memberIds: [] as string[], title: '' },
    };
    expect(MindMapOperationSchema.safeParse(add).success).toBe(false);
    expect(
      MindMapOperationSchema.safeParse({
        type: 'UPDATE_RELATIONSHIP',
        relationshipId: id(20),
        ...existing,
        payload: { changes: {} },
      }).success,
    ).toBe(false);
    expect(
      MindMapOperationSchema.safeParse({
        type: 'ADD_RELATIONSHIP',
        relationshipId: id(20),
        payload: {
          fromTopicId: id(1),
          toTopicId: id(1),
          label: '',
          controls: [
            { dx: 0, dy: 0 },
            { dx: 0, dy: 0 },
          ],
          startArrow: 'NONE',
          endArrow: 'ARROW',
        },
      }).success,
    ).toBe(false);
  });

  it('handles floatingPosition in MOVE_TOPIC', () => {
    const move = (payload: Record<string, unknown>) => ({
      type: 'MOVE_TOPIC',
      topicId: id(1),
      expectedVersion: 1,
      payload: { orderKey: 'a0', side: null, ...payload },
    });
    const parsed = MindMapOperationSchema.parse(move({ parentId: id(9) }));
    expect(parsed).toMatchObject({ payload: { floatingPosition: null } });
    expect(
      MindMapOperationSchema.safeParse(move({ parentId: null, floatingPosition: { x: 1, y: 2 } }))
        .success,
    ).toBe(true);
    expect(
      MindMapOperationSchema.safeParse(move({ parentId: id(9), floatingPosition: { x: 1, y: 2 } }))
        .success,
    ).toBe(false);
  });

  it('rejects duplicate range members', () => {
    expect(
      MindMapOperationSchema.safeParse({
        type: 'ADD_BOUNDARY',
        boundaryId: id(21),
        payload: { parentTopicId: id(1), memberIds: [id(2), id(2)], title: '' },
      }).success,
    ).toBe(false);
  });

  it('keeps boundary and summary conflict states apart', () => {
    const range = { parentTopicId: id(1), memberIds: [id(2)], ...audit, boardId: id(9) };
    const summary = { id: id(22), ...range, topicId: id(23) };
    const boundary = { id: id(21), ...range, title: 'b' };
    const parsedSummary = MindMapConflictSchema.parse({
      target: 'SUMMARY',
      id: id(22),
      current: summary,
    });
    expect(parsedSummary.current).toHaveProperty('topicId', id(23));
    expect(parsedSummary.current).not.toHaveProperty('title');
    expect(
      MindMapConflictSchema.parse({ target: 'BOUNDARY', id: id(21), current: boundary }).current,
    ).toHaveProperty('title', 'b');
  });

  it('discriminates resolutions and conflict targets', () => {
    expect(
      TopicResolutionSchema.safeParse({ kind: 'REATTACHED', topicId: id(1), parentId: id(9) })
        .success,
    ).toBe(true);
    expect(
      TopicResolutionSchema.safeParse({ kind: 'RELATIONSHIP_DROPPED', relationshipId: id(20) })
        .success,
    ).toBe(true);
    expect(
      TopicResolutionSchema.safeParse({ kind: 'RANGE_NORMALISED', rangeId: id(21) }).success,
    ).toBe(true);
    expect(TopicResolutionSchema.safeParse({ kind: 'RANGE_NORMALISED' }).success).toBe(false);
    for (const target of ['RELATIONSHIP', 'BOUNDARY', 'SUMMARY']) {
      expect(MindMapConflictSchema.safeParse({ target, id: id(20), current: null }).success).toBe(
        true,
      );
    }
    expect(
      MindMapConflictSchema.safeParse({
        target: 'RELATIONSHIP',
        id: id(20),
        current: relationship,
      }).success,
    ).toBe(true);
  });
});
