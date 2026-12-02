import { CanvasElementSchema } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import {
  type BoxElementType,
  createConnectorElement,
  createElement,
  createFreehandElement,
  createImageElement,
  createLinkElement,
  describeElement,
  imageInsertSize,
  normalizeBox,
  PEN_STYLE,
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
