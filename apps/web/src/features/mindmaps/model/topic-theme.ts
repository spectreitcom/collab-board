/**
 * The built-in look of MM1 topics, per level (root, main topic, subtopic). MM2 replaces it with selectable themes and
 * per-topic styles (spec "Themes"); until then this is the only theme.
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
