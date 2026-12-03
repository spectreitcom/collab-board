import type { MapFontFamily, MindMapTopic } from '@board/contracts';
import type { ResolvedStyle } from '@board/mindmap-engine';

import { shapeBox } from './topic-shapes';
import {
  FONT_STACKS,
  TOPIC_FONT_FAMILY,
  type TopicLevel,
  TOPIC_STYLES,
  topicFont,
} from './topic-theme';

/** Widest topic box (px, padding included); longer titles wrap at word boundaries, long words inside the word. */
export const TOPIC_MAX_WIDTH = 320;
/** Shown, and measured, for an empty title. It is never stored. */
export const TOPIC_PLACEHOLDER = 'Topic';

/** Marker icons before the title: size and gap (px). */
export const MARKER_SIZE = 16;
export const MARKER_GAP = 4;
/** Note and link indicator icons after the title: size and gap (px). */
export const INDICATOR_SIZE = 16;
export const INDICATOR_GAP = 4;
/** Label chips below the title. */
export const LABEL_CHIP = { height: 18, fontSize: 11, paddingX: 6, gap: 4 } as const;
/** Vertical gap between the image, the title row and the label row. */
export const CONTENT_GAP = 6;
/** Height / width of an image whose size is not known (loading, missing). */
export const UNKNOWN_IMAGE_RATIO = 0.75;
/** Narrowest wrap width of a title squeezed by markers and indicators. */
const MIN_TITLE_WIDTH = 40;

export interface TopicTitleLayout {
  /** The title broken into the lines drawn on the map (explicit line breaks kept). */
  readonly lines: readonly string[];
  /** Box size, padding included. */
  readonly width: number;
  readonly height: number;
}

/** Results are cached by their inputs; a cache starts over when it grows past this many entries. */
const CACHE_LIMIT = 20_000;

function cached<T>(cache: Map<string, T>, key: string, compute: () => T): T {
  const hit = cache.get(key);
  if (hit) return hit;
  const result = compute();
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, result);
  return result;
}

let context: CanvasRenderingContext2D | null | undefined;

function canvasContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  try {
    context =
      typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  } catch {
    context = null;
  }
  return context;
}

type Measure = (text: string) => number;

function measurer(font: string, fontSize: number): Measure {
  const ctx = canvasContext();
  if (!ctx) {
    // No canvas (SSR, tests): an average glyph is about 0.6 em wide.
    const glyph = fontSize * 0.6;
    return (text) => Array.from(text).length * glyph;
  }
  return (text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

/** Greedy word wrap of one paragraph (no line breaks inside) at `maxWidth`. */
function wrapParagraph(paragraph: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  for (const token of paragraph.split(/(\s+)/)) {
    if (token === '') continue;
    if (measure(line + token) <= maxWidth) {
      line += token;
      continue;
    }
    // Break at the whitespace: it is not carried to the next line.
    if (/^\s+$/.test(token)) {
      lines.push(line);
      line = '';
      continue;
    }
    if (line !== '') lines.push(line.trimEnd());
    line = '';
    if (measure(token) <= maxWidth) {
      line = token;
      continue;
    }
    for (const char of Array.from(token)) {
      if (line !== '' && measure(line + char) > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line += char;
      }
    }
  }
  lines.push(line);
  return lines;
}

/** Lines of a text wrapped at `maxWidth` and the width of the widest one. */
function wrapText(
  text: string,
  maxWidth: number,
  measure: Measure,
): { lines: string[]; width: number } {
  const lines = text
    .split('\n')
    .flatMap((paragraph) => wrapParagraph(paragraph, maxWidth, measure));
  return { lines, width: Math.ceil(Math.min(maxWidth, Math.max(...lines.map(measure)))) };
}

const titleCache = new Map<string, TopicTitleLayout>();

/** Lines and box size of a title at an MM1 level, with that level's built-in font and padding. */
export function layoutTopicTitle(title: string, level: TopicLevel): TopicTitleLayout {
  return cached(titleCache, `${level}\u0000${title}`, () => {
    const style = TOPIC_STYLES[level];
    const measure = measurer(topicFont(level), style.fontSize);
    const maxText = TOPIC_MAX_WIDTH - style.paddingX * 2;
    const { lines, width } = wrapText(title === '' ? TOPIC_PLACEHOLDER : title, maxText, measure);
    return {
      lines,
      width: width + style.paddingX * 2,
      height: lines.length * style.lineHeight + style.paddingY * 2,
    };
  });
}

/** Font of a topic title. */
export interface TopicFont {
  readonly size: number;
  /** Line height in px. */
  readonly lineHeight: number;
  readonly bold: boolean;
  readonly italic: boolean;
  /** CSS font stack (`FONT_STACKS` of the map's font family). */
  readonly family: string;
}

export function topicFontOf(
  style: Pick<ResolvedStyle, 'fontSize' | 'bold' | 'italic'>,
  family: string = TOPIC_FONT_FAMILY,
): TopicFont {
  return {
    size: style.fontSize,
    lineHeight: Math.round(style.fontSize * 1.3),
    bold: style.bold,
    italic: style.italic,
    family,
  };
}

/** CSS / canvas font shorthand. */
export function cssFont(font: TopicFont): string {
  return `${font.italic ? 'italic ' : ''}${font.bold ? 'bold' : 'normal'} ${font.size}px ${font.family}`;
}

/** Konva `fontStyle` of a font. */
export function konvaFontStyle(font: TopicFont): string {
  if (font.bold && font.italic) return 'italic bold';
  return font.bold ? 'bold' : font.italic ? 'italic' : 'normal';
}

/** Padding between a topic's border and its content; grows with the font size. */
export function topicPadding(fontSize: number): { x: number; y: number } {
  return { x: Math.round(fontSize * 0.75), y: Math.round(fontSize * 0.5) };
}

const textCache = new Map<string, { lines: readonly string[]; width: number; height: number }>();

/** Lines and text width of a title in a font, wrapped at `maxWidth` (the placeholder for an empty title). */
export function layoutTitleText(
  title: string,
  font: TopicFont,
  maxWidth: number,
): { lines: readonly string[]; width: number; height: number } {
  const css = cssFont(font);
  return cached(textCache, `${css}\u0000${maxWidth}\u0000${title}`, () => {
    const { lines, width } = wrapText(
      title === '' ? TOPIC_PLACEHOLDER : title,
      maxWidth,
      measurer(css, font.size),
    );
    return { lines, width, height: lines.length * font.lineHeight };
  });
}
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where everything inside a topic box is drawn (relative to the box), and the box size. */
export interface TopicContentLayout {
  readonly width: number;
  readonly height: number;
  readonly font: TopicFont;
  readonly lines: readonly string[];
  /** The title text area. */
  readonly title: Box;
  /** Width the title wraps at (the title editor grows up to it). */
  readonly titleMaxWidth: number;
  readonly markers: readonly {
    readonly id: MindMapTopic['markers'][number];
    readonly x: number;
    readonly y: number;
  }[];
  readonly indicators: readonly {
    readonly kind: 'note' | 'link';
    readonly x: number;
    readonly y: number;
  }[];
  readonly labels: readonly {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
  }[];
  readonly image: Box | null;
}

export type TopicContent = Pick<
  MindMapTopic,
  'title' | 'note' | 'markers' | 'labels' | 'hyperlink' | 'image'
>;
export type TopicContentStyle = Pick<ResolvedStyle, 'fontSize' | 'bold' | 'italic' | 'shape'> &
  Partial<Pick<ResolvedStyle, 'textAlign'>>;
/** Natural size of the topic image, when it is known (loaded). */
export type ImageSize = { width: number; height: number } | null | undefined;

const contentCache = new Map<string, TopicContentLayout>();

/** Label chips flowed into rows of at most `maxWidth`. */
function layoutLabels(
  labels: readonly string[],
  maxWidth: number,
  family: string,
): {
  chips: { text: string; x: number; row: number; width: number }[];
  width: number;
  rows: number;
} {
  const measure = measurer(`normal ${LABEL_CHIP.fontSize}px ${family}`, LABEL_CHIP.fontSize);
  const chips: { text: string; x: number; row: number; width: number }[] = [];
  let x = 0;
  let row = 0;
  let width = 0;
  for (const text of labels) {
    const chip = Math.min(maxWidth, Math.ceil(measure(text)) + LABEL_CHIP.paddingX * 2);
    if (x > 0 && x + chip > maxWidth) {
      row++;
      x = 0;
    }
    chips.push({ text, x, row, width: chip });
    x += chip + LABEL_CHIP.gap;
    width = Math.max(width, x - LABEL_CHIP.gap);
  }
  return { chips, width, rows: labels.length > 0 ? row + 1 : 0 };
}

/**
 * Layout of a topic box with its content, top to bottom: the image (at its stored width), the row of markers, title
 * and note / link indicators, then the label chips — each centred, in the map's font family. With `LEFT` / `RIGHT`
 * text alignment the row spans the whole content width instead (markers at its start, indicators at its end, the title
 * area between them), so the title moves even when the image or the labels are wider than it. The box is enlarged per
 * shape so the content fits inside the outline (`shapeBox`). `TopicNode` draws exactly this layout.
 */
export function layoutTopic(
  topic: TopicContent,
  style: TopicContentStyle,
  imageSize?: ImageSize,
  fontFamily: MapFontFamily = 'SANS',
): TopicContentLayout {
  const key = JSON.stringify([
    topic.title,
    topic.markers,
    topic.labels,
    topic.note !== '',
    topic.hyperlink !== null,
    topic.image?.width ?? null,
    imageSize ? imageSize.height / imageSize.width : null,
    style.fontSize,
    style.bold,
    style.italic,
    style.shape,
    style.textAlign ?? 'CENTER',
    fontFamily,
  ]);
  return cached(contentCache, key, () =>
    computeTopicLayout(topic, style, imageSize, FONT_STACKS[fontFamily]),
  );
}

function computeTopicLayout(
  topic: TopicContent,
  style: TopicContentStyle,
  imageSize: ImageSize,
  family: string,
): TopicContentLayout {
  const font = topicFontOf(style, family);
  const padding = topicPadding(font.size);
  const markersWidth = topic.markers.length * (MARKER_SIZE + MARKER_GAP);
  const kinds = [
    ...(topic.note !== '' ? (['note'] as const) : []),
    ...(topic.hyperlink !== null ? (['link'] as const) : []),
  ];
  const indicatorsWidth = kinds.length * (INDICATOR_GAP + INDICATOR_SIZE);
  const titleMaxWidth = Math.max(
    MIN_TITLE_WIDTH,
    TOPIC_MAX_WIDTH - padding.x * 2 - markersWidth - indicatorsWidth,
  );
  const text = layoutTitleText(topic.title, font, titleMaxWidth);
  const rowWidth = markersWidth + text.width + indicatorsWidth;
  const iconRow = topic.markers.length > 0 || kinds.length > 0;
  const rowHeight = Math.max(text.height, iconRow ? MARKER_SIZE : 0);

  const image = topic.image
    ? {
        width: topic.image.width,
        height: Math.round(
          topic.image.width *
            (imageSize && imageSize.width > 0
              ? imageSize.height / imageSize.width
              : UNKNOWN_IMAGE_RATIO),
        ),
      }
    : null;
  const labels = layoutLabels(
    topic.labels,
    Math.max(rowWidth, image?.width ?? 0, TOPIC_MAX_WIDTH - padding.x * 2),
    family,
  );
  const labelsHeight =
    labels.rows > 0 ? labels.rows * LABEL_CHIP.height + (labels.rows - 1) * LABEL_CHIP.gap : 0;

  const contentWidth = Math.max(rowWidth, image?.width ?? 0, labels.width);
  const contentHeight =
    (image ? image.height + CONTENT_GAP : 0) +
    rowHeight +
    (labelsHeight > 0 ? CONTENT_GAP + labelsHeight : 0);
  const {
    width,
    height,
    contentX: left,
    contentY,
  } = shapeBox(style.shape, contentWidth, contentHeight, padding);
  let y = contentY;

  const imageBox = image ? { x: (width - image.width) / 2, y, ...image } : null;
  if (image) y += image.height + CONTENT_GAP;
  // A centred row is as wide as its content; an aligned one spans the content width (the box size is the same).
  const aligned = style.textAlign === 'LEFT' || style.textAlign === 'RIGHT';
  const rowLeft = aligned ? left : (width - rowWidth) / 2;
  const iconY = y + (rowHeight - MARKER_SIZE) / 2;
  const markers = topic.markers.map((id, i) => ({
    id,
    x: rowLeft + i * (MARKER_SIZE + MARKER_GAP),
    y: iconY,
  }));
  const title = {
    x: rowLeft + markersWidth,
    y: y + (rowHeight - text.height) / 2,
    width: aligned ? contentWidth - markersWidth - indicatorsWidth : text.width,
    height: text.height,
  };
  const indicators = kinds.map((kind, i) => ({
    kind,
    x: title.x + title.width + INDICATOR_GAP + i * (INDICATOR_SIZE + INDICATOR_GAP),
    y: iconY,
  }));
  y += rowHeight + CONTENT_GAP;
  const labelsLeft = left + (contentWidth - labels.width) / 2;
  const chips = labels.chips.map((chip) => ({
    text: chip.text,
    x: labelsLeft + chip.x,
    y: y + chip.row * (LABEL_CHIP.height + LABEL_CHIP.gap),
    width: chip.width,
  }));

  return {
    width,
    height,
    font,
    lines: text.lines,
    title,
    titleMaxWidth,
    markers,
    indicators,
    labels: chips,
    image: imageBox,
  };
}

/** Box size of a topic (padding included) — the engine lays out these sizes. */
export function measureTopic(title: string, level: TopicLevel): { width: number; height: number };
/** Box size of a topic with its content, drawn in `style` (see `layoutTopic`). */
export function measureTopic(
  topic: TopicContent,
  style: TopicContentStyle,
  imageSize?: ImageSize,
  fontFamily?: MapFontFamily,
): { width: number; height: number };
export function measureTopic(
  topic: string | TopicContent,
  style: TopicLevel | TopicContentStyle,
  imageSize?: ImageSize,
  fontFamily?: MapFontFamily,
): { width: number; height: number } {
  if (typeof topic === 'string') return layoutTopicTitle(topic, style as TopicLevel);
  const { width, height } = layoutTopic(topic, style as TopicContentStyle, imageSize, fontFamily);
  return { width, height };
}
