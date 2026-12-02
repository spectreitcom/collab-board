/*
 * Built-in themes and topic style resolution (spec "Themes"). The types mirror `ThemeId`, `BranchColoring`,
 * `TopicShape` and `TopicStyle` of `@board/contracts` structurally; the engine does not depend on the contracts.
 */

export const THEME_IDS = ['default', 'dark', 'minimal', 'colourful', 'business'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export type BranchColoring = 'NONE' | 'RAINBOW';
export type TopicShape = 'RECT' | 'ROUNDED' | 'ELLIPSE' | 'UNDERLINE' | 'NONE';

/** Theme level of a topic: the root, its children, deeper topics, floating topics. */
export const THEME_LEVELS = ['root', 'main', 'sub', 'floating'] as const;
export type ThemeLevel = (typeof THEME_LEVELS)[number];

export interface ThemeLevelStyle {
  readonly fill: string;
  readonly borderColor: string;
  readonly textColor: string;
  readonly shape: TopicShape;
  readonly fontSize: number;
  readonly bold: boolean;
  /** Colour of the branch line leading into topics of this level. */
  readonly lineColor: string;
  /** Width of the branch line leading into topics of this level. */
  readonly lineWidth: number;
}

export interface Theme {
  readonly background: string;
  readonly levels: Readonly<Record<ThemeLevel, ThemeLevelStyle>>;
  /** Eight branch colours for `RAINBOW` colouring. */
  readonly rainbow: readonly string[];
}

/** Per-topic overrides; `null` or missing means "use the theme". */
export interface TopicStyleOverride {
  readonly fill?: string | null;
  readonly shape?: TopicShape;
  readonly borderColor?: string | null;
  readonly textColor?: string | null;
  readonly fontSize?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

export interface ResolvedStyle extends ThemeLevelStyle {
  readonly italic: boolean;
}

const RAINBOW_LIGHT = [
  '#e11d48',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0891b2',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
] as const;

const RAINBOW_DARK = [
  '#fb7185',
  '#fb923c',
  '#facc15',
  '#4ade80',
  '#22d3ee',
  '#60a5fa',
  '#a78bfa',
  '#e879f9',
] as const;

export const THEMES: Readonly<Record<ThemeId, Theme>> = {
  default: {
    background: '#f8fafc',
    levels: {
      root: level('#1e293b', '#1e293b', '#ffffff', 'ROUNDED', 20, true, '#94a3b8', 2.5),
      main: level('#e0e7ff', '#6366f1', '#1e1b4b', 'ROUNDED', 16, true, '#94a3b8', 2.5),
      sub: level('#ffffff', '#cbd5e1', '#334155', 'ROUNDED', 14, false, '#94a3b8', 1.5),
      floating: level('#fef9c3', '#eab308', '#422006', 'ROUNDED', 14, false, '#94a3b8', 1.5),
    },
    rainbow: RAINBOW_LIGHT,
  },
  dark: {
    background: '#0f172a',
    levels: {
      root: level('#f8fafc', '#f8fafc', '#0f172a', 'ROUNDED', 20, true, '#64748b', 2.5),
      main: level('#1e293b', '#38bdf8', '#e2e8f0', 'ROUNDED', 16, true, '#64748b', 2.5),
      sub: level('#0f172a', '#334155', '#cbd5e1', 'ROUNDED', 14, false, '#64748b', 1.5),
      floating: level('#422006', '#facc15', '#fef9c3', 'ROUNDED', 14, false, '#64748b', 1.5),
    },
    rainbow: RAINBOW_DARK,
  },
  minimal: {
    background: '#ffffff',
    levels: {
      root: level('#ffffff', '#111827', '#111827', 'RECT', 20, true, '#9ca3af', 2),
      main: level('#ffffff', '#111827', '#111827', 'UNDERLINE', 16, true, '#9ca3af', 1.5),
      sub: level('#ffffff', '#6b7280', '#374151', 'NONE', 14, false, '#9ca3af', 1),
      floating: level('#ffffff', '#9ca3af', '#374151', 'UNDERLINE', 14, false, '#9ca3af', 1),
    },
    rainbow: RAINBOW_LIGHT,
  },
  colourful: {
    background: '#fffbeb',
    levels: {
      root: level('#7c3aed', '#7c3aed', '#ffffff', 'ELLIPSE', 20, true, '#f97316', 3),
      main: level('#ffffff', '#f97316', '#1f2937', 'ROUNDED', 16, true, '#f97316', 3),
      sub: level('#ffffff', '#fdba74', '#374151', 'ROUNDED', 14, false, '#fdba74', 2),
      floating: level('#fce7f3', '#db2777', '#831843', 'ROUNDED', 14, false, '#db2777', 2),
    },
    rainbow: RAINBOW_LIGHT,
  },
  business: {
    background: '#ffffff',
    levels: {
      root: level('#0b3a66', '#0b3a66', '#ffffff', 'RECT', 20, true, '#64748b', 2),
      main: level('#e8eef5', '#0b3a66', '#0b3a66', 'RECT', 16, true, '#64748b', 2),
      sub: level('#ffffff', '#94a3b8', '#1f2937', 'RECT', 14, false, '#94a3b8', 1),
      floating: level('#f1f5f9', '#475569', '#1e293b', 'RECT', 14, false, '#94a3b8', 1),
    },
    rainbow: [
      '#0b3a66',
      '#0f766e',
      '#b45309',
      '#7e22ce',
      '#be123c',
      '#15803d',
      '#1d4ed8',
      '#4d7c0f',
    ],
  },
};

function level(
  fill: string,
  borderColor: string,
  textColor: string,
  shape: TopicShape,
  fontSize: number,
  bold: boolean,
  lineColor: string,
  lineWidth: number,
): ThemeLevelStyle {
  return { fill, borderColor, textColor, shape, fontSize, bold, lineColor, lineWidth };
}

/**
 * The style a topic is drawn with: the theme level, then branch colouring, then the topic's own overrides.
 * `branchIndex` is the index of the root child the topic descends from (the root child itself included), `null` for
 * the root and floating topics. With `RAINBOW`, the line and border colour of the whole branch are
 * `rainbow[branchIndex % 8]`; a topic's own border colour still wins.
 */
export function resolveTopicStyle(
  theme: Theme,
  level: ThemeLevel,
  branchIndex: number | null,
  branchColoring: BranchColoring,
  override: TopicStyleOverride,
): ResolvedStyle {
  const base = theme.levels[level];
  const branchColour =
    branchColoring === 'RAINBOW' && branchIndex !== null
      ? theme.rainbow[branchIndex % theme.rainbow.length]
      : undefined;
  return {
    fill: override.fill ?? base.fill,
    borderColor: override.borderColor ?? branchColour ?? base.borderColor,
    textColor: override.textColor ?? base.textColor,
    shape: override.shape ?? base.shape,
    fontSize: override.fontSize ?? base.fontSize,
    bold: override.bold ?? base.bold,
    italic: override.italic ?? false,
    lineColor: branchColour ?? base.lineColor,
    lineWidth: base.lineWidth,
  };
}

/** WCAG 2.x contrast ratio of two `#rrggbb` colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
