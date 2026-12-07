import { MENTION_TOKEN } from '@board/contracts';

/*
 * The mention input shows `@Display Name` while the body keeps `<@userId>` tokens. These helpers map between the two
 * texts; a displayed mention is atomic: an edit that touches it removes the whole mention.
 */

/** A mention token in the body and its `@Name` in the displayed text (end offsets exclusive). */
export interface MentionSpan {
  bodyStart: number;
  bodyEnd: number;
  displayStart: number;
  displayEnd: number;
}

export interface MentionDisplay {
  text: string;
  spans: MentionSpan[];
}

/** The displayed text of a body; tokens of users without a known name show as `@unknown`. */
export function toDisplay(body: string, names: ReadonlyMap<string, string>): MentionDisplay {
  let text = '';
  let last = 0;
  const spans: MentionSpan[] = [];
  for (const match of body.matchAll(MENTION_TOKEN)) {
    text += body.slice(last, match.index);
    const label = `@${names.get(match[1]!) ?? 'unknown'}`;
    spans.push({
      bodyStart: match.index,
      bodyEnd: match.index + match[0].length,
      displayStart: text.length,
      displayEnd: text.length + label.length,
    });
    text += label;
    last = match.index + match[0].length;
  }
  return { text: text + body.slice(last), spans };
}

/** Body offset of a display offset; an offset inside a mention maps to the mention's end. */
function toBodyOffset(spans: readonly MentionSpan[], offset: number): number {
  let delta = 0;
  for (const span of spans) {
    if (offset <= span.displayStart) break;
    if (offset < span.displayEnd) return span.bodyEnd;
    delta = span.bodyEnd - span.displayEnd;
  }
  return offset + delta;
}

function toDisplayOffset(spans: readonly MentionSpan[], offset: number): number {
  let delta = 0;
  for (const span of spans) {
    if (offset <= span.bodyStart) break;
    if (offset < span.bodyEnd) return span.displayEnd;
    delta = span.displayEnd - span.bodyEnd;
  }
  return offset + delta;
}

export function bodyCaret(
  body: string,
  names: ReadonlyMap<string, string>,
  displayOffset: number,
): number {
  return toBodyOffset(toDisplay(body, names).spans, displayOffset);
}

export function displayCaret(
  body: string,
  names: ReadonlyMap<string, string>,
  bodyOffset: number,
): number {
  return toDisplayOffset(toDisplay(body, names).spans, bodyOffset);
}

/**
 * The body after the displayed text changed to `next`. `caret` (the caret after the edit) disambiguates where the edit
 * happened in repeated text. An edit that touches a mention (inside it, or deleting part of it) removes it entirely.
 */
export function applyDisplayEdit(
  body: string,
  names: ReadonlyMap<string, string>,
  next: string,
  caret?: number,
): string {
  const { text: previous, spans } = toDisplay(body, names);
  const limit = Math.min(previous.length, next.length);
  let suffix = 0;
  const maxSuffix = caret === undefined ? limit : Math.min(limit, next.length - caret);
  while (
    suffix < maxSuffix &&
    previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix++;
  }
  let prefix = 0;
  while (prefix < limit - suffix && previous[prefix] === next[prefix]) prefix++;

  let start = prefix;
  let end = previous.length - suffix;
  const inserted = next.slice(prefix, next.length - suffix);
  for (const span of spans) {
    const overlaps =
      start === end
        ? span.displayStart < start && start < span.displayEnd
        : span.displayStart < end && start < span.displayEnd;
    if (overlaps) {
      start = Math.min(start, span.displayStart);
      end = Math.max(end, span.displayEnd);
    }
  }
  return (
    body.slice(0, toBodyOffset(spans, start)) + inserted + body.slice(toBodyOffset(spans, end))
  );
}

/** The `@query` right before the caret (the `@` starts the text or follows whitespace), or null. */
export function mentionQuery(
  text: string,
  caret: number,
  spans: readonly MentionSpan[],
): string | null {
  if (spans.some((span) => span.displayStart < caret && caret <= span.displayEnd)) return null;
  const match = /(?:^|\s)@([^\s@<>]*)$/.exec(text.slice(0, caret));
  return match ? match[1]! : null;
}
