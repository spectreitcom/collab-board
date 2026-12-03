import {
  NO_INHERITED_LINE,
  resolveTopicStyle,
  THEMES,
  type TopicStyleOverride,
} from '@board/mindmap-engine';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { BOARD, topic } from '../test-fixtures';
import { layoutTopic, layoutTopicTitle, measureTopic, TOPIC_MAX_WIDTH } from './measure-topic';
import { FONT_STACKS, TOPIC_FONT_FAMILY, TOPIC_STYLES } from './topic-theme';

/** jsdom has no canvas: a fake 2D context where every character is 8 px wide. */
const GLYPH = 8;

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        font: '',
        measureText: (text: string) => ({ width: text.length * GLYPH }),
      }) as unknown as CanvasRenderingContext2D,
  );
});

describe('measureTopic', () => {
  it('measures an empty title like the placeholder "Topic"', () => {
    expect(measureTopic('', 1)).toEqual(measureTopic('Topic', 1));
    expect(layoutTopicTitle('', 1).lines).toEqual(['Topic']);
  });

  it('gives 30 lines about 30 line heights', () => {
    const style = TOPIC_STYLES[2];
    const title = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
    const { height } = measureTopic(title, 2);
    expect(height - style.paddingY * 2).toBeCloseTo(30 * style.lineHeight);
  });

  it('wraps a 2 000-character title within the maximum width', () => {
    const words = measureTopic('word '.repeat(400), 1);
    expect(words.width).toBeLessThanOrEqual(TOPIC_MAX_WIDTH);
    expect(words.height).toBeGreaterThan(TOPIC_STYLES[1].lineHeight * 10);

    // A single 2 000-character word is broken inside the word.
    const unbroken = layoutTopicTitle('x'.repeat(2000), 0);
    expect(unbroken.width).toBeLessThanOrEqual(TOPIC_MAX_WIDTH);
    expect(unbroken.lines.join('')).toBe('x'.repeat(2000));
  });

  it('keeps explicit line breaks and fits short titles to their text', () => {
    expect(layoutTopicTitle('a\n\nb', 1).lines).toEqual(['a', '', 'b']);
    expect(measureTopic('ab', 1).width).toBeLessThan(measureTopic('abcdef', 1).width);
  });

  it('caches results by title and level', () => {
    expect(measureTopic('Cached', 0)).toBe(measureTopic('Cached', 0));
    expect(measureTopic('Cached', 0)).not.toBe(measureTopic('Cached', 1));
  });
});

const subStyle = (override: TopicStyleOverride = {}) =>
  resolveTopicStyle({
    theme: THEMES.default,
    level: 'sub',
    depth: 2,
    branchIndex: null,
    branchColoring: 'NONE',
    lineWidthScale: 1,
    override,
    inheritedLine: NO_INHERITED_LINE,
  });
const sub = subStyle();
const idea = (extra: Parameters<typeof topic>[3] = {}) =>
  topic('a', BOARD, 'a0', { title: 'Idea', ...extra });

describe('measureTopic with content', () => {
  it('measures a plain topic by its title at the style font', () => {
    const size = measureTopic(idea(), sub);
    expect(size.width).toBeGreaterThan(4 * GLYPH);
    expect(size.height).toBeGreaterThan(sub.fontSize);
  });

  it('grows by the marker row width (16 px per marker + 4 px gap)', () => {
    const plain = measureTopic(idea(), sub);
    const one = measureTopic(idea({ markers: ['priority-1'] }), sub);
    const two = measureTopic(idea({ markers: ['priority-1', 'flag-red'] }), sub);
    expect(one.width - plain.width).toBe(20);
    expect(two.width - plain.width).toBe(40);
    expect(one.height).toBe(plain.height);
  });

  it('adds note and link indicators after the title', () => {
    const plain = measureTopic(idea(), sub);
    const both = measureTopic(idea({ note: 'n', hyperlink: 'https://example.com/' }), sub);
    expect(both.width - plain.width).toBe(40);
  });

  it('adds a label chip row below and an image above', () => {
    const plain = measureTopic(idea(), sub);
    expect(measureTopic(idea({ labels: ['x'] }), sub).height).toBeGreaterThan(plain.height);

    const image = layoutTopic(idea({ image: { assetId: BOARD, width: 200 } }), sub, {
      width: 400,
      height: 100,
    });
    expect(image.image).toMatchObject({ width: 200, height: 50 });
    expect(image.width).toBeGreaterThanOrEqual(200);
    expect(image.height).toBeGreaterThan(plain.height + 50);
    expect(image.title.y).toBeGreaterThan(image.image!.y + 50);
  });

  it('follows font size, bold and italic', () => {
    const big = subStyle({ fontSize: 32 });
    expect(measureTopic(idea(), big).height).toBeGreaterThan(measureTopic(idea(), sub).height);
    const styled = subStyle({
      bold: true,
      italic: true,
    });
    expect(layoutTopic(idea(), styled).font).toMatchObject({ bold: true, italic: true });
  });

  it('measures in the map font family (SANS by default)', () => {
    expect(FONT_STACKS.SANS).toBe(TOPIC_FONT_FAMILY);
    expect(layoutTopic(idea(), sub).font.family).toBe(FONT_STACKS.SANS);
    const serif = layoutTopic(idea(), sub, null, 'SERIF');
    expect(serif.font.family).toBe(FONT_STACKS.SERIF);
    expect(serif).not.toBe(layoutTopic(idea(), sub, null, 'SANS'));
  });

  it('keeps the ELLIPSE box of earlier versions (content × √2 plus padding)', () => {
    const ellipse = subStyle({ shape: 'ELLIPSE' });
    const rect = layoutTopic(idea(), subStyle({ shape: 'RECT' }));
    const box = layoutTopic(idea(), ellipse);
    const contentWidth = rect.width - 2 * Math.round(ellipse.fontSize * 0.75);
    expect(box.width).toBe(
      Math.ceil(contentWidth * Math.SQRT2 + 2 * Math.round(ellipse.fontSize * 0.75)),
    );
  });

  it('enlarges the box of the new shapes and keeps the content centred', () => {
    const rect = layoutTopic(idea(), subStyle({ shape: 'RECT' }));
    for (const shape of ['DIAMOND', 'HEXAGON', 'CAPSULE', 'PARALLELOGRAM', 'CLOUD'] as const) {
      const box = layoutTopic(idea(), subStyle({ shape }));
      expect(box.width, shape).toBeGreaterThan(rect.width);
      expect(box.title.x + box.title.width / 2).toBeCloseTo(box.width / 2);
    }
  });

  describe('text alignment in a box wider than the title', () => {
    const withImage = idea({ image: { assetId: BOARD, width: 200 } });
    const size = { width: 400, height: 100 };

    it('LEFT and RIGHT give the title the content width, so it starts / ends at the content edges', () => {
      const centre = layoutTopic(withImage, sub, size);
      const image = centre.image!;
      expect(centre.title.width).toBe(4 * GLYPH);
      expect(centre.title.x).toBeGreaterThan(image.x);

      for (const textAlign of ['LEFT', 'RIGHT'] as const) {
        const box = layoutTopic(withImage, subStyle({ textAlign }), size);
        expect(box.width, textAlign).toBe(centre.width);
        expect(box.title.x, textAlign).toBe(image.x);
        expect(box.title.x + box.title.width, textAlign).toBe(image.x + image.width);
        expect(box.lines).toEqual(centre.lines);
      }
    });

    it('LEFT / RIGHT keep markers at the content start and indicators at its end', () => {
      const box = layoutTopic(
        idea({ image: { assetId: BOARD, width: 200 }, markers: ['priority-1'], note: 'n' }),
        subStyle({ textAlign: 'LEFT' }),
        size,
      );
      const image = box.image!;
      expect(box.markers[0]!.x).toBe(image.x);
      expect(box.title.x).toBe(image.x + 20);
      expect(box.indicators[0]!.x + 16).toBe(image.x + image.width);
      expect(box.title.x + box.title.width + 4).toBe(box.indicators[0]!.x);
    });
  });
});
