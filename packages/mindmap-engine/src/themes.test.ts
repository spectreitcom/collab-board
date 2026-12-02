import { describe, expect, it } from 'vitest';

import {
  contrastRatio,
  resolveTopicStyle,
  THEME_IDS,
  THEME_LEVELS,
  THEMES,
  type ThemeId,
} from './themes.js';

const HEX = /^#[0-9a-f]{6}$/;

describe('contrastRatio', () => {
  it('follows WCAG 2.x', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });
});

describe('THEMES', () => {
  it('defines the five built-in themes', () => {
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort());
    expect(THEME_IDS).toEqual(['default', 'dark', 'minimal', 'colourful', 'business']);
  });

  for (const id of THEME_IDS) {
    describe(id, () => {
      const theme = THEMES[id];

      it('has valid colours, eight rainbow colours and font sizes in 10..48', () => {
        expect(theme.background).toMatch(HEX);
        expect(theme.rainbow).toHaveLength(8);
        for (const colour of theme.rainbow) expect(colour).toMatch(HEX);
        for (const level of THEME_LEVELS) {
          const style = theme.levels[level];
          for (const colour of [style.fill, style.borderColor, style.textColor, style.lineColor])
            expect(colour).toMatch(HEX);
          expect(style.fontSize).toBeGreaterThanOrEqual(10);
          expect(style.fontSize).toBeLessThanOrEqual(48);
          expect(style.lineWidth).toBeGreaterThan(0);
        }
      });

      it.each(THEME_LEVELS)(
        '%s: text against fill (and the background) is at least 4.5:1',
        (level) => {
          const style = theme.levels[level];
          expect(contrastRatio(style.textColor, style.fill)).toBeGreaterThanOrEqual(4.5);
          // Shapes without a filled body show the text on the map background.
          if (style.shape === 'NONE' || style.shape === 'UNDERLINE')
            expect(contrastRatio(style.textColor, theme.background)).toBeGreaterThanOrEqual(4.5);
        },
      );
    });
  }
});

describe('resolveTopicStyle', () => {
  const theme = THEMES.default;

  it('without colouring or overrides returns the theme level', () => {
    const { fill, borderColor, textColor, shape, fontSize, bold, lineColor, lineWidth } =
      theme.levels.sub;
    expect(resolveTopicStyle(theme, 'sub', 3, 'NONE', {})).toEqual({
      fill,
      borderColor,
      textColor,
      shape,
      fontSize,
      bold,
      italic: false,
      lineColor,
      lineWidth,
    });
  });

  it('RAINBOW gives a whole branch the colour of its root child', () => {
    for (const branchIndex of [0, 1, 7, 8, 13]) {
      const colour = theme.rainbow[branchIndex % 8];
      for (const level of ['main', 'sub'] as const) {
        const style = resolveTopicStyle(theme, level, branchIndex, 'RAINBOW', {});
        expect(style.lineColor).toBe(colour);
        expect(style.borderColor).toBe(colour);
        expect(style.fill).toBe(theme.levels[level].fill);
      }
    }
    // Branches 0 and 8 share a colour, neighbours do not.
    expect(resolveTopicStyle(theme, 'main', 0, 'RAINBOW', {}).lineColor).not.toBe(
      resolveTopicStyle(theme, 'main', 1, 'RAINBOW', {}).lineColor,
    );
  });

  it('RAINBOW leaves the root and topics outside a branch alone', () => {
    expect(resolveTopicStyle(theme, 'root', null, 'RAINBOW', {}).borderColor).toBe(
      theme.levels.root.borderColor,
    );
    expect(resolveTopicStyle(theme, 'floating', null, 'RAINBOW', {}).lineColor).toBe(
      theme.levels.floating.lineColor,
    );
  });

  it('per-topic overrides win; null means "use the theme"', () => {
    const style = resolveTopicStyle(theme, 'main', 2, 'RAINBOW', {
      fill: '#112233',
      borderColor: '#445566',
      textColor: null,
      shape: 'ELLIPSE',
      fontSize: 30,
      bold: false,
      italic: true,
    });
    expect(style).toMatchObject({
      fill: '#112233',
      borderColor: '#445566',
      textColor: theme.levels.main.textColor,
      shape: 'ELLIPSE',
      fontSize: 30,
      bold: false,
      italic: true,
      lineColor: theme.rainbow[2],
    });
  });

  it('works for every theme id', () => {
    const ids: ThemeId[] = ['default', 'dark', 'minimal', 'colourful', 'business'];
    for (const id of ids)
      expect(resolveTopicStyle(THEMES[id], 'root', null, 'NONE', {})).toBeDefined();
  });
});
