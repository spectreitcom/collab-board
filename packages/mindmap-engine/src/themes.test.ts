import { describe, expect, it } from 'vitest';

import {
  BRANCH_COLORINGS,
  contrastRatio,
  LINE_WIDTH_SCALE,
  readableTextOn,
  resolveTopicStyle,
  type ResolveTopicStyleInput,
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
  it('defines the twelve built-in themes', () => {
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort());
    expect(THEME_IDS).toEqual([
      'default',
      'dark',
      'minimal',
      'colourful',
      'business',
      'pastel',
      'midnight',
      'graphite',
      'forest',
      'ocean',
      'sunset',
      'contrast',
    ]);
  });

  it('the five original themes keep today’s 1.5 px border', () => {
    for (const id of ['default', 'dark', 'minimal', 'colourful', 'business'] as const)
      for (const level of THEME_LEVELS) expect(THEMES[id].levels[level].borderWidth).toBe(1.5);
  });

  it('contrast meets WCAG AAA (7:1) for text on fill, text and borders on the background', () => {
    const theme = THEMES.contrast;
    for (const level of THEME_LEVELS) {
      const style = theme.levels[level];
      expect(contrastRatio(style.textColor, style.fill)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(style.textColor, theme.background)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(style.borderColor, theme.background)).toBeGreaterThanOrEqual(7);
    }
    // Branch colouring replaces borders with the accent or rainbow colours.
    for (const colour of [theme.accent, ...theme.rainbow])
      expect(contrastRatio(colour, theme.background)).toBeGreaterThanOrEqual(7);
  });

  it.each(['pastel', 'midnight', 'graphite', 'forest', 'ocean', 'sunset', 'contrast'] as const)(
    '%s: accent, rainbow and branch line colours are at least 3:1 against the background (WCAG 1.4.11)',
    (id) => {
      const theme = THEMES[id];
      const lineColours = THEME_LEVELS.map((level) => theme.levels[level].lineColor);
      for (const colour of [theme.accent, ...theme.rainbow, ...lineColours])
        expect(
          contrastRatio(colour, theme.background),
          `${colour} on ${theme.background}`,
        ).toBeGreaterThanOrEqual(3);
    },
  );

  for (const id of THEME_IDS) {
    describe(id, () => {
      const theme = THEMES[id];

      it('has valid colours, eight rainbow colours and font sizes in 10..48', () => {
        expect(theme.background).toMatch(HEX);
        expect(theme.rainbow).toHaveLength(8);
        for (const colour of theme.rainbow) expect(colour).toMatch(HEX);
        expect(theme.accent).toMatch(HEX);
        expect(theme.patternColor).toMatch(HEX);
        expect(theme.patternColor).not.toBe(theme.background);
        expect(new Set(theme.rainbow).size).toBe(8);
        for (const level of THEME_LEVELS) {
          const style = theme.levels[level];
          for (const colour of [style.fill, style.borderColor, style.textColor, style.lineColor])
            expect(colour).toMatch(HEX);
          expect(style.fontSize).toBeGreaterThanOrEqual(10);
          expect(style.fontSize).toBeLessThanOrEqual(48);
          expect(style.lineWidth).toBeGreaterThan(0);
          expect(style.borderWidth).toBeGreaterThan(0);
          expect(style.borderWidth).toBeLessThanOrEqual(8);
        }
      });

      it('RAINBOW_FILL text on every rainbow colour is at least 4.5:1', () => {
        for (const colour of theme.rainbow)
          expect(contrastRatio(readableTextOn(colour), colour)).toBeGreaterThanOrEqual(4.5);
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

describe('readableTextOn', () => {
  it('picks white or near-black, whichever contrasts more', () => {
    expect(readableTextOn('#000000')).toBe('#ffffff');
    expect(readableTextOn('#1e3a8a')).toBe('#ffffff');
    expect(readableTextOn('#ffffff')).toBe('#111827');
    expect(readableTextOn('#facc15')).toBe('#111827');
  });
});

describe('LINE_WIDTH_SCALE', () => {
  it('is 0.6 / 1 / 1.6', () => {
    expect(LINE_WIDTH_SCALE).toEqual({ THIN: 0.6, NORMAL: 1, THICK: 1.6 });
  });
});

describe('resolveTopicStyle', () => {
  const theme = THEMES.default;
  const input = (patch: Partial<ResolveTopicStyleInput> = {}): ResolveTopicStyleInput => ({
    theme,
    level: 'sub',
    depth: 2,
    branchIndex: 3,
    branchColoring: 'NONE',
    lineWidthScale: 1,
    override: {},
    inheritedLine: { color: null, width: null },
    ...patch,
  });

  it('without colouring or overrides returns the theme level and the new defaults', () => {
    const { fill, borderColor, textColor, shape, fontSize, bold, lineColor, lineWidth } =
      theme.levels.sub;
    expect(resolveTopicStyle(input())).toEqual({
      fill,
      borderColor,
      textColor,
      shape,
      fontSize,
      bold,
      italic: false,
      lineColor,
      lineWidth,
      borderWidth: 1.5,
      borderStyle: 'SOLID',
      textAlign: 'CENTER',
      underline: false,
      strikethrough: false,
    });
  });

  it('RAINBOW gives a whole branch the colour of its root child', () => {
    for (const branchIndex of [0, 1, 7, 8, 13]) {
      const colour = theme.rainbow[branchIndex % 8];
      for (const level of ['main', 'sub'] as const) {
        const style = resolveTopicStyle(input({ level, branchIndex, branchColoring: 'RAINBOW' }));
        expect(style.lineColor).toBe(colour);
        expect(style.borderColor).toBe(colour);
        expect(style.fill).toBe(theme.levels[level].fill);
        expect(style.textColor).toBe(theme.levels[level].textColor);
      }
    }
    // Branches 0 and 8 share a colour, neighbours do not.
    expect(
      resolveTopicStyle(input({ level: 'main', branchIndex: 0, branchColoring: 'RAINBOW' }))
        .lineColor,
    ).not.toBe(
      resolveTopicStyle(input({ level: 'main', branchIndex: 1, branchColoring: 'RAINBOW' }))
        .lineColor,
    );
  });

  it('MONO gives every branch line and border the theme accent', () => {
    for (const [level, depth, branchIndex] of [
      ['main', 1, 0],
      ['main', 1, 5],
      ['sub', 4, 2],
    ] as const) {
      const style = resolveTopicStyle(input({ level, depth, branchIndex, branchColoring: 'MONO' }));
      expect(style.lineColor).toBe(theme.accent);
      expect(style.borderColor).toBe(theme.accent);
      expect(style.fill).toBe(theme.levels[level].fill);
    }
  });

  it('LEVEL colours by depth: depth d gets rainbow[(d - 1) % 8]', () => {
    for (const depth of [1, 2, 3, 8, 9, 12]) {
      const level = depth === 1 ? 'main' : 'sub';
      for (const branchIndex of [0, 4]) {
        const style = resolveTopicStyle(
          input({ level, depth, branchIndex, branchColoring: 'LEVEL' }),
        );
        expect(style.lineColor).toBe(theme.rainbow[(depth - 1) % 8]);
        expect(style.borderColor).toBe(theme.rainbow[(depth - 1) % 8]);
      }
    }
  });

  it('RAINBOW_FILL fills main topics with the branch colour and picks a readable text colour', () => {
    for (const branchIndex of [0, 2, 9]) {
      const colour = theme.rainbow[branchIndex % 8]!;
      const main = resolveTopicStyle(
        input({ level: 'main', depth: 1, branchIndex, branchColoring: 'RAINBOW_FILL' }),
      );
      expect(main).toMatchObject({
        fill: colour,
        textColor: readableTextOn(colour),
        lineColor: colour,
        borderColor: colour,
      });
      // Deeper topics are coloured as with RAINBOW, not filled.
      const sub = resolveTopicStyle(
        input({ level: 'sub', depth: 2, branchIndex, branchColoring: 'RAINBOW_FILL' }),
      );
      expect(sub).toMatchObject({
        fill: theme.levels.sub.fill,
        textColor: theme.levels.sub.textColor,
        lineColor: colour,
        borderColor: colour,
      });
    }
  });

  it.each(BRANCH_COLORINGS)('%s leaves the root and floating topics alone', (branchColoring) => {
    for (const [level, depth] of [
      ['root', 0],
      ['floating', 0],
    ] as const) {
      const base = theme.levels[level];
      expect(
        resolveTopicStyle(input({ level, depth, branchIndex: null, branchColoring })),
      ).toMatchObject({
        fill: base.fill,
        borderColor: base.borderColor,
        textColor: base.textColor,
        lineColor: base.lineColor,
      });
    }
  });

  it('per-topic overrides win over colouring; null means "use the theme"', () => {
    const style = resolveTopicStyle(
      input({
        level: 'main',
        depth: 1,
        branchIndex: 2,
        branchColoring: 'RAINBOW_FILL',
        override: {
          fill: '#112233',
          borderColor: '#445566',
          textColor: null,
          shape: 'HEXAGON',
          fontSize: 30,
          bold: false,
          italic: true,
          borderWidth: 0,
          borderStyle: 'DOTTED',
          textAlign: 'LEFT',
          underline: true,
          strikethrough: true,
        },
      }),
    );
    expect(style).toMatchObject({
      fill: '#112233',
      borderColor: '#445566',
      // The fill override replaces the branch fill, so the theme's text colour applies again.
      textColor: theme.levels.main.textColor,
      shape: 'HEXAGON',
      fontSize: 30,
      bold: false,
      italic: true,
      lineColor: theme.rainbow[2],
      borderWidth: 0,
      borderStyle: 'DOTTED',
      textAlign: 'LEFT',
      underline: true,
      strikethrough: true,
    });
  });

  it('RAINBOW_FILL: an explicit text colour wins over the readable one', () => {
    const style = resolveTopicStyle(
      input({
        level: 'main',
        depth: 1,
        branchIndex: 0,
        branchColoring: 'RAINBOW_FILL',
        override: { textColor: '#00ff00' },
      }),
    );
    expect(style.fill).toBe(theme.rainbow[0]);
    expect(style.textColor).toBe('#00ff00');
  });

  describe('line precedence: own override, nearest ancestor override, colouring, theme × scale', () => {
    it('the theme width is multiplied by the line width scale', () => {
      expect(resolveTopicStyle(input({ lineWidthScale: 1.6 })).lineWidth).toBeCloseTo(
        theme.levels.sub.lineWidth * 1.6,
      );
      expect(
        resolveTopicStyle(input({ level: 'main', depth: 1, lineWidthScale: 0.6 })).lineWidth,
      ).toBeCloseTo(theme.levels.main.lineWidth * 0.6);
    });

    it('colouring beats the theme line colour', () => {
      expect(resolveTopicStyle(input({ branchColoring: 'MONO' })).lineColor).toBe(theme.accent);
    });

    it('an inherited line beats colouring and the scaled theme width', () => {
      const style = resolveTopicStyle(
        input({
          branchColoring: 'RAINBOW',
          lineWidthScale: 1.6,
          inheritedLine: { color: '#abcdef', width: 6 },
        }),
      );
      expect(style.lineColor).toBe('#abcdef');
      expect(style.lineWidth).toBe(6);
      // The inherited line does not touch the border.
      expect(style.borderColor).toBe(theme.rainbow[3]);
    });

    it('an inherited colour without a width keeps the scaled theme width (and vice versa)', () => {
      const colourOnly = resolveTopicStyle(
        input({ lineWidthScale: 0.6, inheritedLine: { color: '#abcdef', width: null } }),
      );
      expect(colourOnly.lineColor).toBe('#abcdef');
      expect(colourOnly.lineWidth).toBeCloseTo(theme.levels.sub.lineWidth * 0.6);
      const widthOnly = resolveTopicStyle(
        input({ branchColoring: 'MONO', inheritedLine: { color: null, width: 4 } }),
      );
      expect(widthOnly.lineColor).toBe(theme.accent);
      expect(widthOnly.lineWidth).toBe(4);
    });

    it('the topic’s own line override beats the inherited one; null falls back to it', () => {
      const own = resolveTopicStyle(
        input({
          branchColoring: 'RAINBOW',
          lineWidthScale: 1.6,
          inheritedLine: { color: '#abcdef', width: 6 },
          override: { lineColor: '#123456', lineWidth: 2.5 },
        }),
      );
      expect(own.lineColor).toBe('#123456');
      expect(own.lineWidth).toBe(2.5);
      const fallback = resolveTopicStyle(
        input({
          inheritedLine: { color: '#abcdef', width: 6 },
          override: { lineColor: null, lineWidth: null },
        }),
      );
      expect(fallback.lineColor).toBe('#abcdef');
      expect(fallback.lineWidth).toBe(6);
    });
  });

  it('uses the theme border width', () => {
    expect(resolveTopicStyle(input({ theme: THEMES.contrast })).borderWidth).toBe(
      THEMES.contrast.levels.sub.borderWidth,
    );
  });

  it('works for every theme id and level', () => {
    const ids: readonly ThemeId[] = THEME_IDS;
    for (const id of ids)
      for (const level of THEME_LEVELS)
        expect(resolveTopicStyle(input({ theme: THEMES[id], level }))).toBeDefined();
  });
});
