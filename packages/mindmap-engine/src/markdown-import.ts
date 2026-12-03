import { FLOATING_SECTION_TITLE } from './markdown-export.js';

/** A topic read from pasted text or Markdown. */
export interface ImportedNode {
  readonly title: string;
  readonly note?: string;
  /** An `http(s)` link that made up the whole title (`[title](url)`). */
  readonly hyperlink?: string;
  /** Trailing code chips (`` `label` ``), when they form a valid label list. */
  readonly labels?: readonly string[];
  readonly children: readonly ImportedNode[];
}

/** Label limits (`MAX_LABELS_PER_TOPIC` and `LABEL_MAX_LENGTH` of `@board/contracts`). */
const MAX_LABELS = 10;
const LABEL_MAX_LENGTH = 50;

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const BREAK = /^<br\s*\/?>/i;
const HEADING = /^(#{1,6})(?:[ \t]+(.*))?$/;
const LIST_ITEM = /^(?:[-*+•◦▪●○■]|\d{1,9}[.)])(?:\s+|$)(.*)$/;
const QUOTE = /^> ?(.*)$/;

type Token =
  | { readonly kind: 'char'; readonly ch: string; readonly escaped: boolean; readonly raw: string }
  | { readonly kind: 'code'; readonly content: string; readonly raw: string }
  | { readonly kind: 'break'; readonly raw: string };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (ch === '\\' && next !== undefined && ASCII_PUNCTUATION.test(next)) {
      tokens.push({ kind: 'char', ch: next, escaped: true, raw: ch + next });
      i += 2;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (text[i + run] === '`') run++;
      const close = closingFence(text, i + run, run);
      if (close < 0) {
        for (let k = 0; k < run; k++) tokens.push({ kind: 'char', ch, escaped: false, raw: ch });
        i += run;
        continue;
      }
      let content = text.slice(i + run, close);
      if (content.length > 1 && content.startsWith(' ') && content.endsWith(' ') && content.trim())
        content = content.slice(1, -1);
      tokens.push({ kind: 'code', content, raw: text.slice(i, close + run) });
      i = close + run;
      continue;
    }
    const lineBreak = ch === '<' ? BREAK.exec(text.slice(i)) : null;
    if (lineBreak) {
      tokens.push({ kind: 'break', raw: lineBreak[0] });
      i += lineBreak[0].length;
      continue;
    }
    tokens.push({ kind: 'char', ch, escaped: false, raw: ch });
    i++;
  }
  return tokens;
}

/** Start of the next backtick run of exactly `length` from `from`, or -1. */
function closingFence(text: string, from: number, length: number): number {
  let i = from;
  while (i < text.length) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    let run = 1;
    while (text[i + run] === '`') run++;
    if (run === length) return i;
    i += run;
  }
  return -1;
}

const render = (tokens: readonly Token[]) =>
  tokens
    .map((token) => (token.kind === 'char' ? token.ch : token.kind === 'break' ? '\n' : token.raw))
    .join('');

const isSpace = (token: Token | undefined) =>
  token?.kind === 'char' && !token.escaped && /\s/.test(token.ch);

const isMark = (token: Token | undefined, ch: string) =>
  token?.kind === 'char' && !token.escaped && token.ch === ch;

function validLabels(chips: readonly string[]): string[] | null {
  const labels = chips.map((chip) => chip.trim());
  if (labels.length === 0 || labels.length > MAX_LABELS) return null;
  if (labels.some((label) => label === '' || label.length > LABEL_MAX_LENGTH)) return null;
  const unique = new Set(labels.map((label) => label.toLowerCase()));
  return unique.size === labels.length ? labels : null;
}

interface Inline {
  title: string;
  hyperlink?: string;
  labels?: string[];
}

/** Title, link and label chips of a line's text (after its marker). */
function parseInline(text: string): Inline {
  const tokens = tokenize(text);
  let cut = tokens.length;
  const chips: string[] = [];
  for (;;) {
    let end = cut;
    while (end > 0 && isSpace(tokens[end - 1])) end--;
    const token = tokens[end - 1];
    if (token?.kind !== 'code' || (end > 1 && !isSpace(tokens[end - 2]))) break;
    chips.unshift(token.content);
    cut = end - 1;
  }
  const labels = validLabels(chips);
  let body = labels ? tokens.slice(0, cut) : tokens;
  let start = 0;
  let end = body.length;
  while (start < end && isSpace(body[start])) start++;
  while (end > start && isSpace(body[end - 1])) end--;
  body = body.slice(start, end);

  const result: Inline = { title: render(body).trim() };
  if (isMark(body[0], '[') && isMark(body.at(-1), ')')) {
    const close = body.findIndex((token, i) => isMark(token, ']') && isMark(body[i + 1], '('));
    if (close > 0) {
      const target = body
        .slice(close + 2, -1)
        .map((token) => token.raw)
        .join('')
        .trim();
      const url = (target.startsWith('<') && target.endsWith('>') ? target.slice(1, -1) : target)
        .replace(/\\([!-/:-@[-`{-~])/g, '$1')
        .trim();
      result.title = render(body.slice(1, close)).trim();
      // `<…>` targets may contain spaces (`exportMarkdown` writes them so).
      const bracketed = target.startsWith('<') && target.endsWith('>');
      if ((bracketed ? /^https?:\/\/[^\n]+$/i : /^https?:\/\/\S+$/i).test(url))
        result.hyperlink = url;
    }
  }
  if (labels) result.labels = labels;
  return result;
}

interface Building {
  title: string;
  note?: string;
  hyperlink?: string;
  labels?: string[];
  children: Building[];
}

interface Open {
  readonly kind: 'heading' | 'item';
  readonly level: number;
  /** `null` for the floating section, whose topics are top-level nodes. */
  readonly node: Building | null;
}

/** Heading level and text (closing sequence included) of a line, or `null`. */
function headingOf(line: string): { depth: number; raw: string } | null {
  const match = HEADING.exec(line.trimStart());
  return match ? { depth: match[1]!.length, raw: (match[2] ?? '').trim() } : null;
}

/**
 * Index of the floating section heading of an `exportMarkdown` text, or -1: the last `## Floating topics` after a `#`
 * heading (exactly, without a closing sequence), with no level-1 or level-2 heading after it and a `###` heading right
 * after it. Any other heading with that text is an ordinary topic.
 */
function floatingSectionIndex(lines: readonly string[]): number {
  let titleSeen = false;
  let candidate = -1;
  for (const [index, line] of lines.entries()) {
    const heading = headingOf(line);
    if (!heading) continue;
    if (heading.depth <= 2) candidate = -1;
    // Exactly `## Floating topics`: a topic with that title is exported with a closing `##`.
    if (heading.depth === 2 && titleSeen && heading.raw === FLOATING_SECTION_TITLE)
      candidate = index;
    if (heading.depth === 1) titleSeen = true;
  }
  if (candidate < 0) return -1;
  const next = lines[candidate + 1];
  // At least one floating topic (a `###` heading) follows; a bare trailing heading is an ordinary topic.
  return next !== undefined && headingOf(next)?.depth === 3 ? candidate : -1;
}

/**
 * Reads pasted text or Markdown as an outline. Markdown headings (`#` level = depth), list items (`-`, `*`, `+`,
 * `•` and other bullets, `1.`, `1)`) and plain lines are topics; list items and plain lines nest under the heading
 * above them by indentation. Blank lines are skipped; a tab is one level, otherwise the unit is the smallest non-zero
 * space indent; a line indented deeper than one level past the previous becomes its child. A blockquote after a topic
 * is its note. Escapes are removed, `<br>` is a line break, `[title](https://…)` becomes a hyperlink and trailing
 * code chips become labels. The `## Floating topics` section of `exportMarkdown` gives top-level nodes
 * (`floatingSectionIndex`). Nothing is
 * dropped: every non-blank line is a topic or part of a note.
 */
export function importOutline(text: string): ImportedNode[] {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '');
  let unit = Infinity;
  for (const line of lines) {
    const spaces = /^\s*/.exec(line)![0].replace(/\t/g, '').length;
    if (spaces > 0) unit = Math.min(unit, spaces);
  }

  const section = floatingSectionIndex(lines);
  const roots: Building[] = [];
  const stack: Open[] = [];
  let last: Building | null = null;

  const attach = (node: Building) => {
    const parent = stack.at(-1)?.node ?? null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  };
  const make = (inline: Inline): Building => ({ ...inline, children: [] });

  for (const [index, line] of lines.entries()) {
    const indent = /^\s*/.exec(line)![0];
    const body = line.slice(indent.length);
    const tabs = indent.length - indent.replace(/\t/g, '').length;
    const level = tabs + Math.floor((indent.length - tabs) / unit);

    const quote = QUOTE.exec(body);
    if (quote && last) {
      last.note = last.note === undefined ? quote[1]! : `${last.note}\n${quote[1]!}`;
      continue;
    }

    const heading = quote ? null : HEADING.exec(body);
    if (heading) {
      const depth = heading[1]!.length;
      const content = (heading[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '');
      if (index === section) {
        while (stack.length > 0 && (stack.at(-1)!.kind === 'item' || stack.at(-1)!.level >= 2))
          stack.pop();
        stack.push({ kind: 'heading', level: 2, node: null });
        last = null;
        continue;
      }
      while (stack.length > 0 && (stack.at(-1)!.kind === 'item' || stack.at(-1)!.level >= depth))
        stack.pop();
      const node = make(parseInline(content));
      attach(node);
      stack.push({ kind: 'heading', level: depth, node });
      last = node;
      continue;
    }

    const item = quote ? null : LIST_ITEM.exec(body);
    const content = quote ? quote[1]! : item ? item[1]! : body;
    while (stack.length > 0 && stack.at(-1)!.kind === 'item' && stack.at(-1)!.level >= level)
      stack.pop();
    const node = make(parseInline(content));
    attach(node);
    stack.push({ kind: 'item', level, node });
    last = node;
  }
  return roots;
}
