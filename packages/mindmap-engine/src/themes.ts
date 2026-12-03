/*
 * Built-in themes and topic style resolution (spec "Themes", MM2b "styles"). The types mirror `ThemeId`,
 * `BranchColoring`, `MapLineWidth`, `TopicShape`, `TopicBorderStyle`, `TopicTextAlign` and `TopicStyle` of
 * `@board/contracts` structurally; the engine does not depend on the contracts.
 */

export const THEME_IDS = [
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
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const BRANCH_COLORINGS = ['NONE', 'RAINBOW', 'MONO', 'LEVEL', 'RAINBOW_FILL'] as const;
export type BranchColoring = (typeof BRANCH_COLORINGS)[number];

export type TopicShape =
  | 'RECT'
  | 'ROUNDED'
  | 'ELLIPSE'
  | 'UNDERLINE'
  | 'NONE'
  | 'DIAMOND'
  | 'HEXAGON'
  | 'CAPSULE'
  | 'PARALLELOGRAM'
  | 'CLOUD';
export type TopicBorderStyle = 'SOLID' | 'DASHED' | 'DOTTED';
export type TopicTextAlign = 'LEFT' | 'CENTER' | 'RIGHT';

export const MAP_LINE_WIDTHS = ['THIN', 'NORMAL', 'THICK'] as const;
export type MapLineWidth = (typeof MAP_LINE_WIDTHS)[number];

/** Factor applied to the theme's branch line widths by the map's `lineWidth` setting. */
export const LINE_WIDTH_SCALE: Readonly<Record<MapLineWidth, number>> = {
  THIN: 0.6,
  NORMAL: 1,
  THICK: 1.6,
};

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
  /** Width of the topic border (the five original themes: 1.5 everywhere). */
  readonly borderWidth: number;
}

export interface Theme {
  readonly background: string;
  readonly levels: Readonly<Record<ThemeLevel, ThemeLevelStyle>>;
  /** Eight branch colours for `RAINBOW`, `LEVEL` and `RAINBOW_FILL` colouring. */
  readonly rainbow: readonly string[];
  /** Branch line and border colour of `MONO` colouring. */
  readonly accent: string;
  /** Colour of the background pattern (dots / grid). */
  readonly patternColor: string;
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
  readonly borderWidth?: number;
  readonly borderStyle?: TopicBorderStyle;
  readonly textAlign?: TopicTextAlign;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  /** Branch line into this topic and its descendants (unless a descendant sets its own). */
  readonly lineColor?: string | null;
  readonly lineWidth?: number | null;
}

export interface ResolvedStyle extends ThemeLevelStyle {
  readonly italic: boolean;
  readonly borderStyle: TopicBorderStyle;
  readonly textAlign: TopicTextAlign;
  readonly underline: boolean;
  readonly strikethrough: boolean;
}

/** Line set by the nearest ancestor's `lineColor` / `lineWidth` override (`null`: no ancestor sets it). */
export interface InheritedLine {
  readonly color: string | null;
  readonly width: number | null;
}

export const NO_INHERITED_LINE: InheritedLine = { color: null, width: null };

export interface ResolveTopicStyleInput {
  readonly theme: Theme;
  readonly level: ThemeLevel;
  /** Depth in the attached tree: root 0, main topics 1 (floating topics: 0, they are never coloured). */
  readonly depth: number;
  /** Index of the root child the topic descends from (itself included); `null` for the root and floating topics. */
  readonly branchIndex: number | null;
  readonly branchColoring: BranchColoring;
  /** `LINE_WIDTH_SCALE[settings.lineWidth]`; multiplies the theme's line width only. */
  readonly lineWidthScale: number;
  readonly override: TopicStyleOverride;
  readonly inheritedLine: InheritedLine;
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
    accent: '#6366f1',
    patternColor: '#e2e8f0',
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
    accent: '#38bdf8',
    patternColor: '#1e293b',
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
    accent: '#111827',
    patternColor: '#e5e7eb',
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
    accent: '#f97316',
    patternColor: '#fde68a',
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
    accent: '#0b3a66',
    patternColor: '#e2e8f0',
  },
  pastel: {
    background: '#fbfaff',
    levels: {
      root: level('#ddd6fe', '#a78bfa', '#2e1065', 'CAPSULE', 20, true, '#c4b5fd', 3, 2),
      main: level('#fce7f3', '#f9a8d4', '#831843', 'CAPSULE', 16, true, '#c4b5fd', 2.5, 2),
      sub: level('#ffffff', '#ddd6fe', '#4c1d95', 'ROUNDED', 14, false, '#d8b4fe', 1.5),
      floating: level('#ecfeff', '#a5f3fc', '#155e75', 'ROUNDED', 14, false, '#a5f3fc', 1.5),
    },
    rainbow: [
      '#f9a8d4',
      '#fdba74',
      '#fcd34d',
      '#86efac',
      '#5eead4',
      '#93c5fd',
      '#c4b5fd',
      '#f0abfc',
    ],
    accent: '#a78bfa',
    patternColor: '#e9e5f7',
  },
  midnight: {
    background: '#0b1026',
    levels: {
      root: level('#111936', '#22d3ee', '#e0f2fe', 'ROUNDED', 20, true, '#22d3ee', 3, 2),
      main: level('#151d40', '#e879f9', '#f5f3ff', 'ROUNDED', 16, true, '#e879f9', 2.5, 2),
      sub: level('#0b1026', '#a3e635', '#e2e8f0', 'ROUNDED', 14, false, '#a3e635', 1.5),
      floating: level('#1e1b4b', '#22d3ee', '#cffafe', 'ROUNDED', 14, false, '#22d3ee', 1.5),
    },
    rainbow: [
      '#f472b6',
      '#fb923c',
      '#facc15',
      '#a3e635',
      '#22d3ee',
      '#60a5fa',
      '#a78bfa',
      '#e879f9',
    ],
    accent: '#22d3ee',
    patternColor: '#1c2448',
  },
  graphite: {
    background: '#1f2023',
    levels: {
      root: level('#f59e0b', '#f59e0b', '#1c1917', 'RECT', 20, true, '#f59e0b', 2.5),
      main: level('#2d2f33', '#f59e0b', '#f5f5f4', 'RECT', 16, true, '#a1a1aa', 2),
      sub: level('#27292c', '#52525b', '#d4d4d8', 'RECT', 14, false, '#71717a', 1.5),
      floating: level('#33302a', '#fbbf24', '#fef3c7', 'RECT', 14, false, '#71717a', 1.5),
    },
    rainbow: [
      '#f59e0b',
      '#f87171',
      '#fb923c',
      '#a3e635',
      '#2dd4bf',
      '#60a5fa',
      '#a78bfa',
      '#f472b6',
    ],
    accent: '#f59e0b',
    patternColor: '#303236',
  },
  forest: {
    background: '#f6f8f1',
    levels: {
      root: level('#14532d', '#14532d', '#f0fdf4', 'ROUNDED', 20, true, '#8b6b4a', 3),
      main: level('#dcfce7', '#15803d', '#14532d', 'ROUNDED', 16, true, '#8b6b4a', 2.5),
      sub: level('#ffffff', '#a3b18a', '#365314', 'ROUNDED', 14, false, '#b08968', 1.5),
      floating: level('#fef3c7', '#a16207', '#713f12', 'ROUNDED', 14, false, '#b08968', 1.5),
    },
    rainbow: [
      '#15803d',
      '#a16207',
      '#0f766e',
      '#9a3412',
      '#65a30d',
      '#78350f',
      '#047857',
      '#854d0e',
    ],
    accent: '#3f6212',
    patternColor: '#dde5d0',
  },
  ocean: {
    background: '#f0f9ff',
    levels: {
      root: level('#0c4a6e', '#0c4a6e', '#f0f9ff', 'ROUNDED', 20, true, '#0891b2', 3),
      main: level('#cffafe', '#0891b2', '#164e63', 'ROUNDED', 16, true, '#0891b2', 2.5),
      sub: level('#ffffff', '#7dd3fc', '#0c4a6e', 'ROUNDED', 14, false, '#38bdf8', 1.5),
      floating: level('#e0f2fe', '#0284c7', '#075985', 'ROUNDED', 14, false, '#38bdf8', 1.5),
    },
    rainbow: [
      '#0369a1',
      '#0d9488',
      '#2563eb',
      '#0891b2',
      '#4f46e5',
      '#059669',
      '#0e7490',
      '#1d4ed8',
    ],
    accent: '#0369a1',
    patternColor: '#d4e9f7',
  },
  sunset: {
    background: '#fff7ed',
    levels: {
      root: level('#7e22ce', '#7e22ce', '#ffffff', 'ELLIPSE', 20, true, '#f97316', 3),
      main: level('#ffedd5', '#f97316', '#7c2d12', 'ROUNDED', 16, true, '#fb7185', 2.5),
      sub: level('#ffffff', '#fda4af', '#581c87', 'ROUNDED', 14, false, '#fdba74', 1.5),
      floating: level('#f3e8ff', '#a855f7', '#581c87', 'ROUNDED', 14, false, '#c084fc', 1.5),
    },
    rainbow: [
      '#ea580c',
      '#e11d48',
      '#9333ea',
      '#f59e0b',
      '#db2777',
      '#c2410c',
      '#7c3aed',
      '#be123c',
    ],
    accent: '#ea580c',
    patternColor: '#fde3c8',
  },
  contrast: {
    background: '#ffffff',
    levels: {
      root: level('#ffffff', '#000000', '#000000', 'RECT', 22, true, '#000000', 4, 4),
      main: level('#ffffff', '#000000', '#000000', 'ROUNDED', 18, true, '#000000', 3.5, 3),
      sub: level('#ffffff', '#000000', '#000000', 'ROUNDED', 16, false, '#000000', 2.5, 2),
      floating: level('#fef08a', '#000000', '#000000', 'ROUNDED', 16, false, '#000000', 2.5, 2),
    },
    rainbow: [
      '#9f1239',
      '#7c2d12',
      '#713f12',
      '#14532d',
      '#164e63',
      '#1e3a8a',
      '#4c1d95',
      '#701a75',
    ],
    accent: '#000000',
    patternColor: '#d4d4d4',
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
  borderWidth = 1.5,
): ThemeLevelStyle {
  return { fill, borderColor, textColor, shape, fontSize, bold, lineColor, lineWidth, borderWidth };
}

/**
 * The style a topic is drawn with: the theme level, then branch colouring, then the topic's own overrides.
 *
 * Branch colouring (the root and floating topics, `branchIndex === null`, are never coloured):
 * - `RAINBOW`: line and border of the whole branch are `rainbow[branchIndex % 8]`;
 * - `MONO`: every branch line and border is `theme.accent`;
 * - `LEVEL`: a topic at depth `d` gets `rainbow[(d - 1) % 8]`;
 * - `RAINBOW_FILL`: as `RAINBOW`, and main topics are filled with the branch colour, with `readableTextOn` text.
 *
 * Per-topic overrides always win. The branch line into the topic: own override → `inheritedLine` (the nearest
 * ancestor's override) → branch colouring → theme; only the theme width is multiplied by `lineWidthScale`.
 */
export function resolveTopicStyle(input: ResolveTopicStyleInput): ResolvedStyle {
  const { theme, level, override, inheritedLine } = input;
  const base = theme.levels[level];
  const branchColour = branchColourOf(input);
  const branchFill =
    input.branchColoring === 'RAINBOW_FILL' && level === 'main' ? branchColour : undefined;
  // A fill override replaces the branch fill, and with it the readable text colour.
  const filledBy = override.fill === undefined || override.fill === null ? branchFill : undefined;
  return {
    fill: override.fill ?? filledBy ?? base.fill,
    borderColor: override.borderColor ?? branchColour ?? base.borderColor,
    textColor: override.textColor ?? (filledBy ? readableTextOn(filledBy) : base.textColor),
    shape: override.shape ?? base.shape,
    fontSize: override.fontSize ?? base.fontSize,
    bold: override.bold ?? base.bold,
    italic: override.italic ?? false,
    lineColor: override.lineColor ?? inheritedLine.color ?? branchColour ?? base.lineColor,
    lineWidth: override.lineWidth ?? inheritedLine.width ?? base.lineWidth * input.lineWidthScale,
    borderWidth: override.borderWidth ?? base.borderWidth,
    borderStyle: override.borderStyle ?? 'SOLID',
    textAlign: override.textAlign ?? 'CENTER',
    underline: override.underline ?? false,
    strikethrough: override.strikethrough ?? false,
  };
}

function branchColourOf({
  theme,
  depth,
  branchIndex,
  branchColoring,
}: ResolveTopicStyleInput): string | undefined {
  if (branchIndex === null) return undefined;
  switch (branchColoring) {
    case 'NONE':
      return undefined;
    case 'MONO':
      return theme.accent;
    case 'LEVEL':
      return theme.rainbow[(Math.max(depth, 1) - 1) % theme.rainbow.length];
    case 'RAINBOW':
    case 'RAINBOW_FILL':
      return theme.rainbow[branchIndex % theme.rainbow.length];
  }
}

/** `#ffffff` or `#111827`, whichever contrasts more with `fill` (a `#rrggbb` colour). */
export function readableTextOn(fill: string): string {
  return contrastRatio('#ffffff', fill) >= contrastRatio('#111827', fill) ? '#ffffff' : '#111827';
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
