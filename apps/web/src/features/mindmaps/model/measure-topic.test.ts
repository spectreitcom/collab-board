import { beforeAll, describe, expect, it, vi } from 'vitest';

import { layoutTopicTitle, measureTopic, TOPIC_MAX_WIDTH } from './measure-topic';
import { TOPIC_STYLES } from './topic-theme';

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
