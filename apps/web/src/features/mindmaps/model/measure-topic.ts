import { type TopicLevel, TOPIC_STYLES, topicFont } from './topic-theme';

/** Widest topic box (px, padding included); longer titles wrap at word boundaries, long words inside the word. */
export const TOPIC_MAX_WIDTH = 320;
/** Shown, and measured, for an empty title. It is never stored. */
export const TOPIC_PLACEHOLDER = 'Topic';

export interface TopicTitleLayout {
  /** The title broken into the lines drawn on the map (explicit line breaks kept). */
  readonly lines: readonly string[];
  /** Box size, padding included. */
  readonly width: number;
  readonly height: number;
}

/** Results are cached by `(title, level)`; the cache starts over when it grows past this many entries. */
const CACHE_LIMIT = 20_000;
const cache = new Map<string, TopicTitleLayout>();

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

function measurer(level: TopicLevel): Measure {
  const ctx = canvasContext();
  if (!ctx) {
    // No canvas (SSR, tests): an average glyph is about 0.6 em wide.
    const glyph = TOPIC_STYLES[level].fontSize * 0.6;
    return (text) => Array.from(text).length * glyph;
  }
  const font = topicFont(level);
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

/** Lines and box size of a title at a level, laid out exactly as `TopicNode` draws it. */
export function layoutTopicTitle(title: string, level: TopicLevel): TopicTitleLayout {
  const key = `${level}\u0000${title}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const style = TOPIC_STYLES[level];
  const measure = measurer(level);
  const maxText = TOPIC_MAX_WIDTH - style.paddingX * 2;
  const text = title === '' ? TOPIC_PLACEHOLDER : title;
  const lines = text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, maxText, measure));
  const textWidth = Math.min(maxText, Math.max(...lines.map(measure)));
  const result: TopicTitleLayout = {
    lines,
    width: Math.ceil(textWidth) + style.paddingX * 2,
    height: lines.length * style.lineHeight + style.paddingY * 2,
  };
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, result);
  return result;
}

/** Box size of a topic (padding included) — the engine lays out these sizes. */
export function measureTopic(title: string, level: TopicLevel): { width: number; height: number } {
  return layoutTopicTitle(title, level);
}
