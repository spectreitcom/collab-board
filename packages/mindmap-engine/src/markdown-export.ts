import { compareTopicOrder } from './ordering.js';
import type { SourceSummary, SourceTopic } from './types.js';

export interface MarkdownExportInput {
  readonly topics: Readonly<Record<string, SourceTopic>>;
  readonly summaries: Readonly<Record<string, SourceSummary>>;
  /** The map's root (then floating topics follow) or the root of an exported branch. */
  readonly rootId: string;
  /** Folded topics; only used when `includeCollapsed` is false. */
  readonly collapsed?: ReadonlySet<string>;
  /** Whether descendants of folded topics are exported (otherwise they are left out with their summaries). */
  readonly includeCollapsed: boolean;
}

/** Heading text of the section that lists the floating topics (`importOutline` reads it back as top-level nodes). */
export const FLOATING_SECTION_TITLE = 'Floating topics';

const SECTION_LINE = `## ${FLOATING_SECTION_TITLE}`;

/** Prefix of summary topics, which follow the last topic they summarise. */
export const SUMMARY_PREFIX = 'Σ ';

/** Escaped anywhere in a title: backslash, code, emphasis, links, HTML, headings, strikethrough. */
const ESCAPE_ANYWHERE = /[\\`*_[\]<>#~]/g;

/**
 * A title as Markdown inline text: special characters are backslash-escaped, a leading list marker (`-`, `+`, `1.`,
 * `1)`) is defused and line breaks become `<br>` — so `importOutline` gives the title back unchanged.
 */
export function escapeMarkdownTitle(title: string): string {
  return title
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(ESCAPE_ANYWHERE, '\\$&'))
    .join('<br>')
    .replace(/^[+-]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2');
}

/** A label as an inline code span; the fence is longer than any backtick run inside. */
function codeSpan(label: string): string {
  const longest = Math.max(0, ...(label.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = label.startsWith('`') || label.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${label}${pad}${fence}`;
}

function linkTarget(url: string): string {
  return /[\s()<>\\`]/.test(url) ? `<${url.replace(/[\\<>]/g, '\\$&')}>` : url;
}

function topicText(topic: SourceTopic, summary: boolean): string {
  const title = (summary ? SUMMARY_PREFIX : '') + escapeMarkdownTitle(topic.title);
  const linked = topic.hyperlink ? `[${title}](${linkTarget(topic.hyperlink)})` : title;
  return [linked, ...topic.labels.map(codeSpan)].filter((part) => part !== '').join(' ');
}

interface Entry {
  readonly id: string;
  readonly depth: number;
  readonly summary: boolean;
}

/**
 * The map (or a branch) as Markdown: depths 0–2 are `#`/`##`/`###` headings, deeper topics nested `- ` list items
 * (2-space indent). A note follows its topic as a blockquote, labels are appended as code chips and a hyperlink turns
 * the title into a link. Summary topics follow their last member, prefixed `Σ `. Exporting the map's root appends
 * the floating topics under `## Floating topics` (each a `###` heading). A depth-1 topic with that very title is
 * written `## Floating topics ##` (a closing sequence, rendered the same), which is never read as the section.
 */
export function exportMarkdown(input: MarkdownExportInput): string {
  const { topics, summaries, rootId, collapsed, includeCollapsed } = input;
  const root = topics[rootId];
  if (!root) throw new Error(`Topic ${rootId} is missing`);

  const children = new Map<string, SourceTopic[]>();
  const floating: SourceTopic[] = [];
  for (const topic of Object.values(topics)) {
    if (topic.parentId === null) {
      if (topic.floatingPosition !== null && topic.id !== rootId) floating.push(topic);
      continue;
    }
    if (topic.summaryId !== null) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic);
    else children.set(topic.parentId, [topic]);
  }
  const summariesOf = new Map<string, SourceSummary[]>();
  for (const summary of Object.values(summaries)) {
    const topic = topics[summary.topicId];
    if (topic?.summaryId !== summary.id || topic.parentId !== summary.parentTopicId) continue;
    const list = summariesOf.get(summary.parentTopicId);
    if (list) list.push(summary);
    else summariesOf.set(summary.parentTopicId, [summary]);
  }

  /** Ordinary children in order, each summary topic right after its last member. */
  const shownChildren = (id: string): { id: string; summary: boolean }[] => {
    if (!includeCollapsed && collapsed?.has(id)) return [];
    const ordinary = (children.get(id) ?? []).sort(compareTopicOrder).map((t) => t.id);
    const anchored = new Map<number, string[]>();
    const own = [...(summariesOf.get(id) ?? [])].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    for (const summary of own) {
      const last = Math.max(...summary.memberIds.map((member) => ordinary.indexOf(member)));
      const at = last < 0 ? ordinary.length - 1 : last;
      const list = anchored.get(at);
      if (list) list.push(summary.topicId);
      else anchored.set(at, [summary.topicId]);
    }
    const result = (anchored.get(-1) ?? []).map((topicId) => ({ id: topicId, summary: true }));
    ordinary.forEach((childId, index) => {
      result.push({ id: childId, summary: false });
      for (const topicId of anchored.get(index) ?? []) result.push({ id: topicId, summary: true });
    });
    return result;
  };

  const lines: string[] = [];
  let previous: 'heading' | 'item' | null = null;
  const visited = new Set<string>();

  /** Writes a tree; its first `headingDepths` levels are headings starting at `headingLevel`. */
  const writeTree = (treeRootId: string, headingLevel: number, headingDepths: number) => {
    const stack: Entry[] = [{ id: treeRootId, depth: 0, summary: false }];
    while (stack.length > 0) {
      const entry = stack.pop()!;
      const topic = topics[entry.id];
      if (!topic || visited.has(entry.id)) continue;
      visited.add(entry.id);
      const text = topicText(topic, entry.summary);
      let quotePrefix: string;
      if (entry.depth < headingDepths) {
        if (previous !== null) lines.push('');
        const hashes = '#'.repeat(headingLevel + entry.depth);
        const line = text === '' ? hashes : `${hashes} ${text}`;
        // A topic titled like the floating section gets a closing `##` (same rendering) to tell them apart.
        lines.push(line === SECTION_LINE ? `${line} ##` : line);
        quotePrefix = '';
        previous = 'heading';
      } else {
        if (previous === 'heading') lines.push('');
        const indent = '  '.repeat(entry.depth - headingDepths);
        lines.push(text === '' ? `${indent}-` : `${indent}- ${text}`);
        quotePrefix = `${indent}  `;
        previous = 'item';
      }
      if (topic.note !== '') {
        for (const line of topic.note.replace(/\r\n?/g, '\n').split('\n')) {
          lines.push(line === '' ? `${quotePrefix}>` : `${quotePrefix}> ${line}`);
        }
      }
      const next = shownChildren(entry.id);
      for (let i = next.length - 1; i >= 0; i--) {
        stack.push({ id: next[i]!.id, depth: entry.depth + 1, summary: next[i]!.summary });
      }
    }
  };

  writeTree(rootId, 1, 3);
  const isMapRoot = root.parentId === null && root.floatingPosition === null;
  if (isMapRoot && floating.length > 0) {
    lines.push('', SECTION_LINE);
    previous = 'heading';
    for (const topic of floating.sort(compareTopicOrder)) writeTree(topic.id, 3, 1);
  }
  return `${lines.join('\n')}\n`;
}
