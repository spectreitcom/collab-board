import type { MapFontFamily } from '@board/contracts';
import type { ResolvedStyle } from '@board/mindmap-engine';

/**
 * Topic levels (root, main topic, subtopic) and the MM1 look per level. The map is drawn with the themes of
 * `@board/mindmap-engine` and per-topic styles (spec "Themes"); `TOPIC_STYLES` only backs the title-only
 * `measureTopic(title, level)` / `layoutTopicTitle` kept for MM1 callers.
 */
export type TopicLevel = 0 | 1 | 2;

export interface TopicStyle {
  readonly fontSize: number;
  readonly fontWeight: 'normal' | '600' | 'bold';
  /** Line height in px (multiples of the font size). */
  readonly lineHeight: number;
  readonly paddingX: number;
  readonly paddingY: number;
  readonly fill: string;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly cornerRadius: number;
  readonly textColor: string;
}

export const TOPIC_FONT_FAMILY =
  'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** CSS font stacks of the map's `fontFamily` setting (system fonts only, no web fonts are loaded). */
export const FONT_STACKS: Readonly<Record<MapFontFamily, string>> = {
  SANS: TOPIC_FONT_FAMILY,
  SERIF: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  MONO: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  HANDWRITTEN: '"Segoe Print", "Bradley Hand", "Comic Sans MS", Chalkboard, "Marker Felt", cursive',
};

export const TOPIC_STYLES: Readonly<Record<TopicLevel, TopicStyle>> = {
  0: {
    fontSize: 20,
    fontWeight: 'bold',
    lineHeight: 26,
    paddingX: 20,
    paddingY: 14,
    fill: '#1e293b',
    stroke: '#1e293b',
    strokeWidth: 0,
    cornerRadius: 12,
    textColor: '#ffffff',
  },
  1: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
    paddingX: 14,
    paddingY: 9,
    fill: '#e0e7ff',
    stroke: '#6366f1',
    strokeWidth: 1.5,
    cornerRadius: 8,
    textColor: '#1e1b4b',
  },
  2: {
    fontSize: 14,
    fontWeight: 'normal',
    lineHeight: 19,
    paddingX: 10,
    paddingY: 6,
    fill: '#ffffff',
    stroke: '#cbd5e1',
    strokeWidth: 1,
    cornerRadius: 6,
    textColor: '#334155',
  },
};

/** Colours shared by all levels. */
export const MAP_COLORS = {
  connector: '#94a3b8',
  selection: '#2563eb',
  dropTarget: '#16a34a',
  placeholder: '#94a3b8',
  badge: '#475569',
} as const;

/** Level of a topic at `depth` (0 = root). */
export function topicLevel(depth: number): TopicLevel {
  return depth <= 0 ? 0 : depth === 1 ? 1 : 2;
}

/** CSS / canvas font shorthand of a level. */
export function topicFont(level: TopicLevel): string {
  const style = TOPIC_STYLES[level];
  return `${style.fontWeight} ${style.fontSize}px ${TOPIC_FONT_FAMILY}`;
}

/** Corner radius of `ROUNDED` boxes; `CAPSULE` boxes are fully rounded. */
export function cornerRadiusOf(
  style: Pick<ResolvedStyle, 'shape' | 'fontSize'>,
  height: number,
): number {
  if (style.shape === 'CAPSULE') return height / 2;
  return style.shape === 'ROUNDED' ? Math.min(Math.round(style.fontSize * 0.6), height / 2) : 0;
}
