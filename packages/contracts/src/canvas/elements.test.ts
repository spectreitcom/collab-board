import { describe, expect, it } from 'vitest';

import {
  ArrowheadSchema,
  CanvasElementSchema,
  type ConnectorProperties,
  connectorLabel,
  ELEMENT_MIN_SIZE,
  type StickyNoteElement,
} from '../index.js';

const note: StickyNoteElement = {
  id: '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e6f',
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  type: 'STICKY_NOTE',
  x: -120.5,
  y: 40,
  width: 200,
  height: 200,
  rotation: 0,
  orderKey: 'a0',
  opacity: 1,
  locked: false,
  visible: true,
  parentId: null,
  properties: {
    text: 'Hello',
    backgroundColor: '#fde68a',
    textColor: '#1f2937',
    fontFamily: 'SANS',
    fontSize: 20,
    textAlign: 'center',
    verticalAlign: 'middle',
  },
  version: 1,
  createdBy: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  updatedBy: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  deletedAt: null,
};

const ok = (value: unknown) => CanvasElementSchema.safeParse(value).success;

describe('canvas element contracts', () => {
  it('accepts a valid sticky note', () => {
    expect(ok(note)).toBe(true);
  });

  it('requires finite coordinates within board-space limits (spec 10.13)', () => {
    expect(ok({ ...note, x: Number.POSITIVE_INFINITY })).toBe(false);
    expect(ok({ ...note, y: Number.NaN })).toBe(false);
    expect(ok({ ...note, x: 2_000_000 })).toBe(false);
  });

  it('keeps opacity between 0 and 1 and rotation in [0, 360)', () => {
    expect(ok({ ...note, opacity: 1.01 })).toBe(false);
    expect(ok({ ...note, opacity: 0 })).toBe(true);
    expect(ok({ ...note, rotation: 360 })).toBe(false);
  });

  it('validates properties according to the element type', () => {
    expect(ok({ ...note, type: 'RECTANGLE' })).toBe(false);
    expect(ok({ ...note, type: 'CONNECTOR' })).toBe(false);
    expect(ok({ ...note, properties: { ...note.properties, backgroundColor: 'yellow' } })).toBe(
      false,
    );
  });

  it('enforces type-specific minimum sizes', () => {
    expect(ok({ ...note, width: 20 })).toBe(false);
    const rectangle = {
      ...note,
      type: 'RECTANGLE',
      width: 10,
      height: 10,
      properties: {
        fillColor: 'transparent',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: '',
        textColor: '#111827',
        fontSize: 16,
        textAlign: 'center',
      },
    };
    expect(ok(rectangle)).toBe(true);
  });

  it('rejects order keys with unexpected characters', () => {
    expect(ok({ ...note, orderKey: 'a 0' })).toBe(false);
    expect(ok({ ...note, orderKey: '' })).toBe(false);
  });
});

describe('media, drawing and connector elements', () => {
  const base = {
    id: note.id,
    boardId: note.boardId,
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    orderKey: 'a1',
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    version: 1,
    createdBy: note.createdBy,
    updatedBy: note.createdBy,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    deletedAt: null,
  };
  const OTHER = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

  it('accepts images and link cards with a validated video embed', () => {
    expect(
      ok({
        ...base,
        type: 'IMAGE',
        properties: {
          assetId: OTHER,
          originalWidth: 800,
          originalHeight: 400,
          alt: '',
          crop: null,
        },
      }),
    ).toBe(true);
    const link = {
      ...base,
      type: 'LINK',
      width: 320,
      height: 200,
      properties: {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        title: 'Video',
        description: '',
        siteName: 'YouTube',
        imageAssetId: null,
        embed: { provider: 'youtube', videoId: 'dQw4w9WgXcQ' },
      },
    };
    expect(ok(link)).toBe(true);
    expect(ok({ ...link, properties: { ...link.properties, url: 'javascript:alert(1)' } })).toBe(
      false,
    );
    expect(
      ok({
        ...link,
        properties: { ...link.properties, embed: { provider: 'youtube', videoId: '<x>' } },
      }),
    ).toBe(false);
  });

  it('limits freehand points and requires pairs', () => {
    const stroke = {
      ...base,
      type: 'FREEHAND',
      properties: {
        points: [0, 0, 10, 10],
        strokeColor: '#111827',
        strokeWidth: 3,
        tension: 0.4,
        tool: 'pen',
      },
    };
    expect(ok(stroke)).toBe(true);
    expect(ok({ ...stroke, properties: { ...stroke.properties, points: [0, 0, 1] } })).toBe(false);
    expect(
      ok({ ...stroke, properties: { ...stroke.properties, points: new Array(10_002).fill(1) } }),
    ).toBe(false);
  });

  it('does not let a connector connect an element to itself', () => {
    const end = (elementId: string | null) => ({ elementId, anchor: 'auto', x: 0, y: 0 });
    const connector = {
      ...base,
      type: 'CONNECTOR',
      properties: {
        source: end(note.id),
        target: end(OTHER),
        routing: 'straight',
        strokeColor: '#111827',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'none',
        endArrowhead: 'arrow',
        points: [],
      },
    };
    expect(ok(connector)).toBe(true);
    expect(
      ok({ ...connector, properties: { ...connector.properties, target: end(note.id) } }),
    ).toBe(false);
    expect(
      ok({
        ...connector,
        properties: { ...connector.properties, source: end(null), target: end(null) },
      }),
    ).toBe(true);
    for (const routing of ['orthogonal', 'curved']) {
      expect(ok({ ...connector, properties: { ...connector.properties, routing } })).toBe(true);
    }
    expect(ok({ ...connector, properties: { ...connector.properties, routing: 'zigzag' } })).toBe(
      false,
    );
  });
});

describe('frames, groups and connector routing (Phase 7)', () => {
  const { properties: _p, type: _t, ...base } = note;

  it('accepts frames with a title and groups without properties', () => {
    expect(
      ok({ ...base, type: 'FRAME', properties: { title: 'Sprint', backgroundColor: '#ffffff' } }),
    ).toBe(true);
    expect(
      ok({
        ...base,
        type: 'FRAME',
        properties: { title: 'x'.repeat(201), backgroundColor: '#ffffff' },
      }),
    ).toBe(false);
    expect(ok({ ...base, type: 'GROUP', width: 1, height: 1, properties: {} })).toBe(true);
    expect(
      ok({
        ...base,
        type: 'FRAME',
        width: 10,
        height: 10,
        properties: { title: '', backgroundColor: '#ffffff' },
      }),
    ).toBe(false);
  });

  it('accepts a pool: a frame with 1–50 lanes with unique ids and positive sizes', () => {
    const pool = (lanes: unknown) =>
      ok({
        ...base,
        type: 'FRAME',
        properties: { title: 'Order', backgroundColor: '#ffffff', lanes },
      });
    const lane = (id: string, size = 1) => ({ id, name: `Lane ${id}`, size });
    expect(pool([lane('a'), lane('b', 2.5)])).toBe(true);
    expect(pool([])).toBe(false);
    expect(pool([lane('a'), lane('a')])).toBe(false);
    expect(pool([lane('a', 0)])).toBe(false);
    expect(pool(Array.from({ length: 51 }, (_, i) => lane(`l${i}`)))).toBe(false);
    expect(pool([{ ...lane('a'), name: 'x'.repeat(129) }])).toBe(false);
  });

  it('accepts members of a container', () => {
    expect(ok({ ...note, parentId: '6f1c7a3e-2b1d-4c5e-9f00-1a2b3c4d5e70' })).toBe(true);
  });
});

describe('connector labels and arrowheads', () => {
  const { properties: _p, type: _t, ...base } = note;
  const end = { elementId: null, anchor: 'auto', x: 0, y: 0 } as const;
  const properties: ConnectorProperties = {
    source: end,
    target: { ...end, x: 100 },
    routing: 'straight',
    strokeColor: '#111827',
    strokeWidth: 2,
    strokeStyle: 'solid',
    startArrowhead: 'none',
    endArrowhead: 'arrow',
    points: [],
  };
  const connector = (extra: Record<string, unknown> = {}) => ({
    ...base,
    type: 'CONNECTOR',
    properties: { ...properties, ...extra },
  });

  it('accepts a connector without label fields', () => {
    expect(ok(connector())).toBe(true);
  });

  it('accepts labels up to 200 characters and rejects longer', () => {
    for (const field of ['startLabel', 'middleLabel', 'endLabel']) {
      expect(ok(connector({ [field]: 'x'.repeat(200) }))).toBe(true);
      expect(ok(connector({ [field]: 'x'.repeat(201) }))).toBe(false);
    }
  });

  it('accepts every notation arrowhead', () => {
    const kinds = [
      'none',
      'arrow',
      'open-arrow',
      'circle',
      'triangle',
      'diamond',
      'diamond-filled',
      'er-one',
      'er-only-one',
      'er-zero-or-one',
      'er-many',
      'er-one-or-many',
      'er-zero-or-many',
    ];
    expect([...ArrowheadSchema.options].sort()).toEqual([...kinds].sort());
    for (const kind of kinds) {
      expect(ok(connector({ startArrowhead: kind, endArrowhead: kind }))).toBe(true);
    }
    expect(ok(connector({ endArrowhead: 'crow' }))).toBe(false);
  });

  it('connectorLabel returns empty string for missing slots', () => {
    expect(connectorLabel(properties, 'end')).toBe('');
    expect(connectorLabel({ ...properties, middleLabel: 'yes' }, 'middle')).toBe('yes');
  });
});

describe('text box styling', () => {
  const text = (extra: Record<string, unknown> = {}) => ({
    ...note,
    type: 'TEXT',
    width: 240,
    height: 48,
    properties: {
      text: 'Title',
      color: '#111827',
      fontFamily: 'SANS',
      fontSize: 24,
      textAlign: 'left',
      ...extra,
    },
  });

  it('accepts text boxes saved before styling existed', () => {
    expect(ok(text())).toBe(true);
  });

  it('accepts weight, slant and text style', () => {
    expect(ok(text({ fontWeight: 'bold', fontStyle: 'italic', textStyle: 'heading1' }))).toBe(true);
    expect(ok(text({ fontWeight: 'heavy' }))).toBe(false);
    expect(ok(text({ fontStyle: 'oblique' }))).toBe(false);
    expect(ok(text({ textStyle: 'heading9' }))).toBe(false);
  });
});

describe('flowchart symbol elements', () => {
  const shape = {
    fillColor: 'transparent',
    strokeColor: '#111827',
    strokeWidth: 2,
    borderRadius: 0,
    borderStyle: 'solid',
    text: 'Step',
    textColor: '#111827',
    fontSize: 16,
    textAlign: 'center',
  };

  it.each([
    'TERMINATOR',
    'PARALLELOGRAM',
    'SUBPROCESS',
    'PREPARATION',
    'FINAL_STATE',
    'INTERMEDIATE_EVENT',
    'GATEWAY_EXCLUSIVE',
    'GATEWAY_PARALLEL',
    'GATEWAY_INCLUSIVE',
  ] as const)('accepts %s with shape properties and a 4x4 minimum size', (type) => {
    const element = { ...note, type, width: 160, height: 120, properties: shape };
    expect(CanvasElementSchema.safeParse(element).success).toBe(true);
    expect(CanvasElementSchema.safeParse({ ...element, width: 4, height: 4 }).success).toBe(true);
    expect(CanvasElementSchema.safeParse({ ...element, width: 3 }).success).toBe(false);
    expect(ELEMENT_MIN_SIZE[type]).toEqual({ width: 4, height: 4 });
  });
});

describe('ENTITY element', () => {
  const column = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    name: 'id',
    type: 'uuid',
    pk: true,
    fk: false,
    ...extra,
  });
  const entity = (extra: Record<string, unknown> = {}, columns = [column('c1'), column('c2')]) => ({
    ...note,
    type: 'ENTITY',
    width: 240,
    height: 100,
    properties: {
      name: 'users',
      columns,
      headerColor: '#bfdbfe',
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
      ...extra,
    },
  });

  it('accepts an entity with two columns and a 120x4 minimum', () => {
    expect(ok(entity())).toBe(true);
    expect(ok({ ...entity(), width: 120, height: 4 })).toBe(true);
    expect(ok({ ...entity(), width: 119 })).toBe(false);
    expect(ELEMENT_MIN_SIZE.ENTITY).toEqual({ width: 120, height: 4 });
  });

  it('limits the number of columns to 100', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => column(`c${i}`));
    expect(ok(entity({}, many(100)))).toBe(true);
    expect(ok(entity({}, many(101)))).toBe(false);
  });

  it('rejects duplicate column ids', () => {
    expect(ok(entity({}, [column('c1'), column('c1')]))).toBe(false);
  });

  it('limits text lengths', () => {
    expect(ok(entity({ name: 'x'.repeat(128) }))).toBe(true);
    expect(ok(entity({ name: 'x'.repeat(129) }))).toBe(false);
    expect(ok(entity({}, [column('c1', { name: 'x'.repeat(129) })]))).toBe(false);
    expect(ok(entity({}, [column('c1', { type: 'x'.repeat(129) })]))).toBe(false);
    expect(ok(entity({}, [column('x'.repeat(33))]))).toBe(false);
  });
});

describe('connector column endpoints', () => {
  const E1 = '11111111-1111-4111-8111-111111111111';
  const E2 = '22222222-2222-4222-8222-222222222222';
  const { properties: _p, type: _t, ...base } = note;
  const end = { elementId: null, anchor: 'auto', x: 0, y: 0 } as const;
  const connector = (source: Record<string, unknown>, target: Record<string, unknown>) => ({
    ...base,
    type: 'CONNECTOR',
    properties: {
      source: { ...end, ...source },
      target: { ...end, x: 100, ...target },
      routing: 'straight',
      strokeColor: '#111827',
      strokeWidth: 2,
      strokeStyle: 'solid',
      startArrowhead: 'none',
      endArrowhead: 'arrow',
      points: [],
    },
  });

  it('accepts endpoints with and without columnId', () => {
    expect(ok(connector({ elementId: E1, columnId: 'c1' }, { elementId: E2 }))).toBe(true);
    expect(ok(connector({ elementId: E1 }, { elementId: E2 }))).toBe(true);
    expect(ok(connector({ elementId: E1, columnId: 'x'.repeat(33) }, { elementId: E2 }))).toBe(
      false,
    );
  });

  it('allows a self-relation only between two different columns', () => {
    const e = { elementId: E1 };
    expect(ok(connector({ ...e, columnId: 'a' }, { ...e, columnId: 'b' }))).toBe(true);
    expect(ok(connector(e, e))).toBe(false);
    expect(ok(connector({ ...e, columnId: 'a' }, { ...e, columnId: 'a' }))).toBe(false);
    expect(ok(connector({ ...e, columnId: 'a' }, e))).toBe(false);
    expect(ok(connector(e, { ...e, columnId: 'b' }))).toBe(false);
  });

  it('accepts lifeline heights and allows a self-message between two different heights', () => {
    const e = { elementId: E1 };
    expect(ok(connector({ ...e, lifelineY: 80 }, { elementId: E2, lifelineY: 80 }))).toBe(true);
    expect(ok(connector({ ...e, lifelineY: -1 }, { elementId: E2 }))).toBe(false);
    expect(ok(connector({ ...e, lifelineY: 80 }, { ...e, lifelineY: 120 }))).toBe(true);
    expect(ok(connector({ ...e, lifelineY: 80 }, { ...e, lifelineY: 80.5 }))).toBe(false);
    expect(ok(connector({ ...e, lifelineY: 80 }, e))).toBe(false);
  });
});

describe('LIFELINE element', () => {
  const lifeline = (extra: Record<string, unknown> = {}) => ({
    ...note,
    type: 'LIFELINE',
    width: 120,
    height: 360,
    properties: {
      name: ':Server',
      kind: 'object',
      activations: [{ id: 'a', top: 60, height: 80 }],
      headerColor: '#e0e7ff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
      ...extra,
    },
  });

  it('accepts a lifeline with a 60x80 minimum and both kinds', () => {
    expect(ok(lifeline())).toBe(true);
    expect(ok(lifeline({ kind: 'actor' }))).toBe(true);
    expect(ok(lifeline({ kind: 'robot' }))).toBe(false);
    expect(ok({ ...lifeline(), width: 59 })).toBe(false);
    expect(ok({ ...lifeline(), height: 79 })).toBe(false);
  });

  it('validates activation bars', () => {
    expect(ok(lifeline({ activations: [] }))).toBe(true);
    expect(ok(lifeline({ activations: [{ id: 'a', top: 10, height: 7 }] }))).toBe(false);
    expect(ok(lifeline({ activations: [{ id: 'a', top: -1, height: 20 }] }))).toBe(false);
    const twice = [
      { id: 'a', top: 10, height: 20 },
      { id: 'a', top: 40, height: 20 },
    ];
    expect(ok(lifeline({ activations: twice }))).toBe(false);
    const many = Array.from({ length: 101 }, (_, i) => ({ id: `a${i}`, top: i, height: 8 }));
    expect(ok(lifeline({ activations: many }))).toBe(false);
  });
});

describe('UML_CLASS element', () => {
  const member = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    text: '+ name: String',
    static: false,
    ...extra,
  });
  const umlClass = (
    extra: Record<string, unknown> = {},
    attributes = [member('a1')],
    methods = [member('m1', { text: '+ save(): void' })],
  ) => ({
    ...note,
    type: 'UML_CLASS',
    width: 240,
    height: 100,
    properties: {
      name: 'User',
      stereotype: '',
      abstract: false,
      attributes,
      methods,
      headerColor: '#fef3c7',
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
      ...extra,
    },
  });

  it('accepts a class with a 120x4 minimum and empty compartments', () => {
    expect(ok(umlClass())).toBe(true);
    expect(ok(umlClass({}, [], []))).toBe(true);
    expect(ok({ ...umlClass(), width: 119 })).toBe(false);
    expect(ELEMENT_MIN_SIZE.UML_CLASS).toEqual({ width: 120, height: 4 });
  });

  it('defaults the stereotype, abstract flag and colours', () => {
    const parsed = CanvasElementSchema.parse(
      umlClass({
        stereotype: undefined,
        abstract: undefined,
        headerColor: undefined,
        fontSize: undefined,
      }),
    );
    expect(parsed.properties).toMatchObject({
      stereotype: '',
      abstract: false,
      headerColor: '#fef3c7',
      fontSize: 14,
    });
  });

  it('limits members per compartment to 100', () => {
    const many = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => member(`${prefix}${i}`));
    expect(ok(umlClass({}, many('a', 100), many('m', 100)))).toBe(true);
    expect(ok(umlClass({}, many('a', 101), []))).toBe(false);
    expect(ok(umlClass({}, [], many('m', 101)))).toBe(false);
  });

  it('rejects member ids repeated within or across compartments', () => {
    expect(ok(umlClass({}, [member('x'), member('x')], []))).toBe(false);
    expect(ok(umlClass({}, [member('x')], [member('x')]))).toBe(false);
  });

  it('limits text lengths', () => {
    expect(ok(umlClass({ name: 'x'.repeat(128) }))).toBe(true);
    expect(ok(umlClass({ name: 'x'.repeat(129) }))).toBe(false);
    expect(ok(umlClass({ stereotype: 'x'.repeat(65) }))).toBe(false);
    expect(ok(umlClass({}, [member('a', { text: 'x'.repeat(256) })]))).toBe(true);
    expect(ok(umlClass({}, [member('a', { text: 'x'.repeat(257) })]))).toBe(false);
    expect(ok(umlClass({}, [member('x'.repeat(33))]))).toBe(false);
  });
});
