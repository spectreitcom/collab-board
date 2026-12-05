import { CanvasElementSchema } from '@board/contracts';
import { entityHeight } from '@board/canvas-engine';
import { describe, expect, it } from 'vitest';

import {
  type BoxElementType,
  colorPropertyOf,
  createConnectorElement,
  createElement,
  createFreehandElement,
  createImageElement,
  createLinkElement,
  currentColor,
  DEFAULT_SIZE,
  derivedHeightOf,
  describeElement,
  ELEMENT_LABEL,
  hasDerivedHeight,
  hitShapeOf,
  isNextStepSource,
  isTextElementType,
  imageInsertSize,
  konvaFontStyle,
  normalizeBox,
  paletteFor,
  PEN_STYLE,
  textInsets,
  textOf,
  withPropertyDefaults,
} from './element-model';

const context = {
  boardId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
  userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  orderKey: 'a0',
  now: new Date('2026-12-01T10:00:00.000Z'),
};

const TYPES: BoxElementType[] = [
  'STICKY_NOTE',
  'TEXT',
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
  'TERMINATOR',
  'PARALLELOGRAM',
  'SUBPROCESS',
  'PREPARATION',
];

describe('createElement', () => {
  it.each(TYPES)('creates a %s that satisfies the shared contract', (type) => {
    const element = createElement(type, { x: -10, y: 20, width: 200, height: 200 }, context);
    expect(CanvasElementSchema.safeParse(element).success).toBe(true);
    expect(element.type).toBe(type);
  });

  it('enforces the type minimum size', () => {
    const note = createElement('STICKY_NOTE', { x: 0, y: 0, width: 5, height: 5 }, context);
    expect(note.width).toBe(40);
    expect(note.height).toBe(40);
  });
});

describe('normalizeBox', () => {
  it('replaces non-finite numbers, clamps coordinates and normalizes rotation', () => {
    expect(
      normalizeBox('RECTANGLE', {
        x: Number.NaN,
        y: 5e9,
        width: Number.POSITIVE_INFINITY,
        height: 10,
        rotation: -90,
      }),
    ).toEqual({ x: 0, y: 1_000_000, width: 4, height: 10, rotation: 270 });
  });
});

describe('describeElement', () => {
  it('includes the text when present', () => {
    const note = createElement('STICKY_NOTE', { x: 0, y: 0, width: 100, height: 100 }, context);
    if (note.type !== 'STICKY_NOTE') throw new Error('expected a sticky note');
    expect(describeElement(note)).toBe('Sticky note');
    expect(
      describeElement({ ...note, properties: { ...note.properties, text: '  Ship it ' } }),
    ).toBe('Sticky note: Ship it');
  });
});

describe('media, drawing and connector factories', () => {
  const ASSET = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

  it('inserts images at their natural size, scaled down to 480 on the longest side', () => {
    expect(imageInsertSize(200, 100)).toEqual({ width: 200, height: 100 });
    expect(imageInsertSize(1920, 1080)).toEqual({ width: 480, height: 270 });
    const image = createImageElement(
      { x: 0, y: 0 },
      { assetId: ASSET, width: 1920, height: 1080, alt: 'Screenshot' },
      context,
    );
    expect(CanvasElementSchema.safeParse(image).success).toBe(true);
    expect(image).toMatchObject({ x: -240, y: -135, width: 480, height: 270 });
    expect(describeElement(image)).toBe('Image: Screenshot');
  });

  it('creates link cards, taller when they have a picture or a video', () => {
    const plain = createLinkElement(
      { x: 0, y: 0 },
      {
        url: 'https://example.com/',
        title: 'Example',
        description: '',
        siteName: 'example.com',
        imageAssetId: null,
        embed: null,
      },
      context,
    );
    const video = createLinkElement(
      { x: 0, y: 0 },
      {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        title: '',
        description: '',
        siteName: 'YouTube',
        imageAssetId: null,
        embed: { provider: 'youtube', videoId: 'dQw4w9WgXcQ' },
      },
      context,
    );
    expect(CanvasElementSchema.safeParse(plain).success).toBe(true);
    expect(CanvasElementSchema.safeParse(video).success).toBe(true);
    expect(plain.height).toBeLessThan(video.height);
    expect(describeElement(plain)).toBe('Link: Example');
    expect(describeElement(video)).toBe(
      'YouTube video: https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
  });

  it('stores strokes relative to their padded bounds', () => {
    const stroke = createFreehandElement(
      [
        { x: 10, y: 10 },
        { x: 30, y: 20 },
      ],
      'pen',
      PEN_STYLE.pen,
      context,
    );
    expect(CanvasElementSchema.safeParse(stroke).success).toBe(true);
    expect(stroke).toMatchObject({ x: 8.5, y: 8.5, width: 23, height: 13 });
    if (stroke.type !== 'FREEHAND') throw new Error('expected a stroke');
    expect(stroke.properties.points).toEqual([1.5, 1.5, 21.5, 11.5]);
    const dot = createFreehandElement(
      [{ x: 0, y: 0 }],
      'highlighter',
      PEN_STYLE.highlighter,
      context,
    );
    expect(CanvasElementSchema.safeParse(dot).success).toBe(true);
    expect(dot.opacity).toBe(0.45);
    expect(describeElement(dot)).toBe('Highlight');
  });

  it('creates connectors that satisfy the contract', () => {
    const connector = createConnectorElement(
      { elementId: null, anchor: 'auto', x: 0, y: 0 },
      { elementId: null, anchor: 'auto', x: 100, y: 0 },
      context,
    );
    expect(CanvasElementSchema.safeParse(connector).success).toBe(true);
  });
});

describe('text styling', () => {
  const rect = { x: 0, y: 0, width: 240, height: 48 };

  it('new text boxes are valid paragraph text, and take a given appearance', () => {
    const plain = createElement('TEXT', rect, context);
    expect(CanvasElementSchema.safeParse(plain).success).toBe(true);
    expect(plain.type === 'TEXT' && plain.properties).toMatchObject({
      textStyle: 'body',
      fontWeight: 'normal',
      fontStyle: 'normal',
    });
    const heading = createElement('TEXT', rect, context, {
      textStyle: 'heading2',
      fontSize: 36,
      fontWeight: 'bold',
      fontStyle: 'italic',
      color: '#dc2626',
    });
    expect(CanvasElementSchema.safeParse(heading).success).toBe(true);
    expect(heading.type === 'TEXT' && heading.properties).toMatchObject({
      textStyle: 'heading2',
      fontSize: 36,
      color: '#dc2626',
    });
  });

  it('fills styling of text boxes saved before it existed', () => {
    const text = createElement('TEXT', rect, context);
    if (text.type !== 'TEXT') throw new Error('expected text');
    const { fontWeight: _w, fontStyle: _s, textStyle: _t, ...legacy } = text.properties;
    const filled = withPropertyDefaults({ ...text, properties: legacy });
    expect(filled.properties).toMatchObject({
      fontWeight: 'normal',
      fontStyle: 'normal',
      textStyle: 'body',
    });
    expect(withPropertyDefaults(text)).toBe(text);
  });

  it('maps weight and slant to Konva font styles', () => {
    expect(konvaFontStyle('normal', 'normal')).toBe('normal');
    expect(konvaFontStyle('bold', 'normal')).toBe('bold');
    expect(konvaFontStyle('normal', 'italic')).toBe('italic');
    expect(konvaFontStyle('bold', 'italic')).toBe('italic bold');
  });
});

describe('flowchart symbols', () => {
  const SYMBOLS = ['TERMINATOR', 'PARALLELOGRAM', 'SUBPROCESS', 'PREPARATION'] as const;
  const rect = { x: 0, y: 0, width: 160, height: 120 };

  it.each(SYMBOLS)('%s defaults to 160 x 120', (type) => {
    expect(DEFAULT_SIZE[type]).toEqual({ width: 160, height: 120 });
  });

  it('maps symbols to hit shapes', () => {
    expect(hitShapeOf('TERMINATOR')).toBe('terminator');
    expect(hitShapeOf('PARALLELOGRAM')).toBe('parallelogram');
    expect(hitShapeOf('PREPARATION')).toBe('preparation');
    expect(hitShapeOf('SUBPROCESS')).toBe('rect');
  });

  it('computes text insets per type', () => {
    expect(textInsets('RECTANGLE', 160, 120)).toEqual({ x: 8, y: 8 });
    expect(textInsets('PARALLELOGRAM', 160, 120)).toEqual({ x: 40, y: 8 });
    expect(textInsets('TERMINATOR', 160, 120)).toEqual({ x: 38, y: 8 });
    // The rounded ends have radius min(w, h) / 2, so a tall terminator insets by its width, not its height.
    expect(textInsets('TERMINATOR', 60, 160)).toEqual({ x: 23, y: 8 });
    expect(textInsets('SUBPROCESS', 160, 120)).toEqual({ x: 24, y: 8 });
    expect(textInsets('PREPARATION', 160, 120)).toEqual({ x: 40, y: 8 });
    expect(textInsets('STICKY_NOTE', 200, 200)).toEqual({ x: 12, y: 12 });
    expect(textInsets('TEXT', 240, 48)).toEqual({ x: 4, y: 4 });
  });

  it.each(SYMBOLS)('creates %s with the rectangle shape defaults', (type) => {
    const symbol = createElement(type, rect, context);
    const rectangle = createElement('RECTANGLE', rect, context);
    if (symbol.type === 'RECTANGLE' || rectangle.type !== 'RECTANGLE')
      throw new Error('unexpected');
    expect(symbol.properties).toEqual({ ...rectangle.properties, borderRadius: 0 });
  });

  it('treats symbols as text elements with labels', () => {
    expect(isTextElementType('PREPARATION')).toBe(true);
    expect(ELEMENT_LABEL.TERMINATOR).toBe('Start / end');
  });
});

describe('entities', () => {
  const rect = { x: 10, y: 20, width: 240, height: 500 };

  it('creates an entity named table with one id column and a derived height', () => {
    const entity = createElement('ENTITY', rect, context);
    if (entity.type !== 'ENTITY') throw new Error('expected an entity');
    expect(CanvasElementSchema.safeParse(entity).success).toBe(true);
    expect(entity.width).toBe(240);
    expect(entity.height).toBeCloseTo(58.8);
    expect(entity.rotation).toBe(0);
    expect(entity.properties.name).toBe('table');
    expect(entity.properties.columns).toHaveLength(1);
    const [column] = entity.properties.columns;
    expect(column).toMatchObject({ name: 'id', type: 'uuid', pk: true, fk: false });
    expect(column!.id.length).toBeGreaterThan(0);
    expect(entity.properties).toMatchObject({
      headerColor: '#bfdbfe',
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
    });
  });

  it('gives new entities distinct column ids', () => {
    const a = createElement('ENTITY', rect, context);
    const b = createElement('ENTITY', rect, context);
    if (a.type !== 'ENTITY' || b.type !== 'ENTITY') throw new Error('expected entities');
    expect(a.properties.columns[0]!.id).not.toBe(b.properties.columns[0]!.id);
  });

  it('places entities with the default size', () => {
    expect(DEFAULT_SIZE.ENTITY.width).toBe(240);
    expect(DEFAULT_SIZE.ENTITY.height).toBeCloseTo(58.8);
  });

  it('keeps entities unrotated and derives their height in normalizeBox', () => {
    const box = normalizeBox(
      'ENTITY',
      { x: 0, y: 0, width: 300, height: 999, rotation: 45 },
      entityHeight(14, 3),
    );
    expect(box.rotation).toBe(0);
    expect(box.width).toBe(300);
    expect(box.height).toBeCloseTo(114.8);
  });

  it('creates a class with empty compartments and a derived height, never rotated', () => {
    const umlClass = createElement('UML_CLASS', rect, context);
    if (umlClass.type !== 'UML_CLASS') throw new Error('expected a class');
    expect(umlClass.properties).toMatchObject({
      name: 'ClassName',
      stereotype: '',
      abstract: false,
      attributes: [],
      methods: [],
    });
    expect(umlClass.height).toBeCloseTo(DEFAULT_SIZE.UML_CLASS.height);
    expect(hasDerivedHeight('UML_CLASS')).toBe(true);
    expect(hasDerivedHeight('RECTANGLE')).toBe(false);
    expect(normalizeBox('UML_CLASS', { ...umlClass, rotation: 30 }).rotation).toBe(0);
    expect(describeElement(umlClass)).toBe('Class: ClassName');
    expect(textOf(umlClass)).toBe('ClassName');
    expect(colorPropertyOf(umlClass)).toBe('headerColor');
    expect(paletteFor(umlClass)[0]).toBe(currentColor(umlClass));
  });

  it('creates a final state as a 32x32 bullseye shape that is not a next-step source', () => {
    const final = createElement('FINAL_STATE', rect, context);
    expect(final.properties).toMatchObject({ fillColor: '#ffffff', strokeColor: '#111827' });
    expect(DEFAULT_SIZE.FINAL_STATE).toEqual({ width: 32, height: 32 });
    expect(ELEMENT_LABEL.FINAL_STATE).toBe('Final state');
    expect(hitShapeOf('FINAL_STATE')).toBe('ellipse');
    expect(isTextElementType('FINAL_STATE')).toBe(true);
    expect(isNextStepSource('FINAL_STATE')).toBe(false);
    expect(describeElement(final)).toBe('Final state');
    expect(CanvasElementSchema.safeParse(final).success).toBe(true);
  });

  it.each([
    ['INTERMEDIATE_EVENT', 'ellipse', 'Intermediate event'],
    ['GATEWAY_EXCLUSIVE', 'diamond', 'Exclusive gateway'],
    ['GATEWAY_PARALLEL', 'diamond', 'Parallel gateway'],
    ['GATEWAY_INCLUSIVE', 'diamond', 'Inclusive gateway'],
  ] as const)('creates the BPMN shape %s (hit %s), not a next-step source', (type, hit, label) => {
    const shape = createElement(type, rect, context);
    expect(shape.properties).toMatchObject({ fillColor: '#ffffff', strokeColor: '#111827' });
    expect(hitShapeOf(type)).toBe(hit);
    expect(isNextStepSource(type)).toBe(false);
    expect(describeElement(shape)).toBe(label);
    expect(CanvasElementSchema.safeParse(shape).success).toBe(true);
  });

  it('derives the class height from the stereotype and member counts', () => {
    const umlClass = createElement('UML_CLASS', rect, context);
    if (umlClass.type !== 'UML_CLASS') throw new Error('expected a class');
    const member = { id: 'a', text: 'x', static: false };
    const plain = derivedHeightOf('UML_CLASS', umlClass.properties)!;
    const more = derivedHeightOf('UML_CLASS', {
      ...umlClass.properties,
      stereotype: 'interface',
      attributes: [member],
    })!;
    expect(more).toBeGreaterThan(plain);
    expect(derivedHeightOf('RECTANGLE', umlClass.properties)).toBeUndefined();
  });

  it('describes entities, exposes the name as text and colours the header', () => {
    const entity = createElement('ENTITY', rect, context);
    expect(ELEMENT_LABEL.ENTITY).toBe('Entity');
    expect(hitShapeOf('ENTITY')).toBe('rect');
    expect(textOf(entity)).toBe('table');
    expect(describeElement(entity)).toBe('Entity: table');
    expect(colorPropertyOf(entity)).toBe('headerColor');
    expect(currentColor(entity)).toBe('#bfdbfe');
    expect(paletteFor(entity)).toContain('#bfdbfe');
    expect(paletteFor(entity)).not.toContain('transparent');
    expect(isTextElementType('ENTITY')).toBe(false);
  });
});
