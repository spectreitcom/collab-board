import { describe, expect, it } from 'vitest';

import { exportMarkdown } from './markdown-export.js';
import { importOutline, type ImportedNode } from './markdown-import.js';
import type { SourceTopic } from './types.js';

/** Titles and hierarchy only, as nested `[title, children]` pairs (leaves are plain strings). */
type Shape = string | [string, Shape[]];
const shape = (nodes: readonly ImportedNode[]): Shape[] =>
  nodes.map((node) =>
    node.children.length === 0 ? node.title : [node.title, shape(node.children)],
  );

describe('importOutline', () => {
  it('reads tab-indented lines (a tab is one level)', () => {
    expect(shape(importOutline('Root\n\tA\n\t\tA1\n\tB\n'))).toEqual([
      ['Root', [['A', ['A1']], 'B']],
    ]);
  });

  it('reads 2-space and 4-space indents (the unit is the smallest non-zero indent)', () => {
    expect(shape(importOutline('Root\n  A\n    A1\n  B'))).toEqual([
      ['Root', [['A', ['A1']], 'B']],
    ]);
    expect(shape(importOutline('Root\n    A\n        A1\n    B'))).toEqual([
      ['Root', [['A', ['A1']], 'B']],
    ]);
  });

  it('reads mixed tabs and spaces', () => {
    expect(shape(importOutline('Root\n\tA\n    A1\n  B'))).toEqual([
      ['Root', [['A', ['A1']], 'B']],
    ]);
    expect(shape(importOutline('Root\n  A\n\t  A1'))).toEqual([['Root', [['A', ['A1']]]]]);
  });

  it('accepts mixed bullets and numbered items', () => {
    expect(shape(importOutline('- a\n  * b\n  + c\n1. d\n   2) e\n• f\n  ◦ g'))).toEqual([
      ['a', ['b', 'c']],
      ['d', ['e']],
      ['f', ['g']],
    ]);
  });

  it('skips blank lines', () => {
    expect(shape(importOutline('\n\nRoot\n\n   \n  A\n\n\n  B\n\n'))).toEqual([
      ['Root', ['A', 'B']],
    ]);
  });

  it('keeps a first line indented deeper than the next at the top level', () => {
    expect(shape(importOutline('    a\nb\n  c'))).toEqual(['a', ['b', ['c']]]);
  });

  it('makes an over-indented line a child of the previous line', () => {
    expect(shape(importOutline('a\n      b\n  c'))).toEqual([['a', ['b', 'c']]]);
  });

  it('reads • bullets pasted from Word or Docs', () => {
    expect(shape(importOutline('• One\n\t• Two\n\t\t• Three\n• Four'))).toEqual([
      ['One', [['Two', ['Three']]]],
      'Four',
    ]);
  });

  it('mixes headings with lists and plain lines', () => {
    const text = '# Title\n## Sub\n- item\n  - sub item\n## Sub2\ntext\n### Deep #\n# Second';
    expect(shape(importOutline(text))).toEqual([
      [
        'Title',
        [
          ['Sub', [['item', ['sub item']]]],
          ['Sub2', ['text', 'Deep']],
        ],
      ],
      'Second',
    ]);
  });

  it('turns a blockquote after an item into its note', () => {
    const nodes = importOutline('- a\n  > first\n  >\n  >  second\n- b\n> stray\n\n> more');
    expect(nodes.map((node) => node.note)).toEqual(['first\n\n second', 'stray\nmore']);
    expect(shape(importOutline('> lonely quote'))).toEqual(['lonely quote']);
  });

  it('unescapes escapes and reads <br> as a line break', () => {
    expect(importOutline('- \\#1 \\*a\\* \\_b\\_ \\`c\\` 1\\. x<br>y C:\\Users')[0]!.title).toBe(
      '#1 *a* _b_ `c` 1. x\ny C:\\Users',
    );
  });

  it('reads links and trailing label chips', () => {
    expect(importOutline('- [Docs](https://example.com/docs) `one` `two words`')[0]).toEqual({
      title: 'Docs',
      hyperlink: 'https://example.com/docs',
      labels: ['one', 'two words'],
      children: [],
    });
    expect(importOutline('# [Wiki](<https://en.wikipedia.org/wiki/Foo_(bar)>)')[0]).toMatchObject({
      title: 'Wiki',
      hyperlink: 'https://en.wikipedia.org/wiki/Foo_(bar)',
    });
    // Not a web link: the text stays.
    expect(importOutline('- [mail](mailto:a@b.c)')[0]).toEqual({ title: 'mail', children: [] });
    // Code inside the text and invalid chips stay in the title.
    expect(importOutline('- Run `npm i` now')[0]!.title).toBe('Run `npm i` now');
    expect(importOutline('- Dup `a` `A`')[0]).toEqual({ title: 'Dup `a` `A`', children: [] });
  });

  it('returns several top-level nodes and reads the floating section as top-level nodes', () => {
    expect(shape(importOutline('a\nb\nc'))).toEqual(['a', 'b', 'c']);
    const text = '# Root\n\n## A\n\n## Floating topics\n\n### F\n\n- F1\n  - F2\n\n### G\n';
    expect(shape(importOutline(text))).toEqual([['Root', ['A']], ['F', [['F1', ['F2']]]], 'G']);
  });

  it('keeps a "Floating topics" heading that is not the export section', () => {
    // A list follows: an ordinary heading of a pasted document.
    expect(shape(importOutline('# Notes\n## Floating topics\n- a\n- b'))).toEqual([
      ['Notes', [['Floating topics', ['a', 'b']]]],
    ]);
    // Only the last one can be the section; an earlier one is an ordinary topic.
    expect(
      shape(importOutline('# Root\n## Floating topics\n### kid\n## Floating topics\n### F')),
    ).toEqual([['Root', [['Floating topics', ['kid']]]], 'F']);
    // A heading of level 1 or 2 after it: not the (final) section.
    expect(shape(importOutline('# R\n## Floating topics\n### k\n## Other'))).toEqual([
      ['R', [['Floating topics', ['k']], 'Other']],
    ]);
  });

  it('keeps a bare trailing "Floating topics" heading as a topic', () => {
    expect(shape(importOutline('# Notes\n## Floating topics'))).toEqual([
      ['Notes', ['Floating topics']],
    ]);
    expect(shape(importOutline('# Notes\n\n## Floating topics\n\n'))).toEqual([
      ['Notes', ['Floating topics']],
    ]);
  });

  it('round-trips a childless topic titled like the floating section', () => {
    const base = { note: '', markers: [], labels: [], hyperlink: null, image: null, style: {} };
    const plain = { ...base, side: null, summaryId: null, floatingPosition: null };
    const topics: Record<string, SourceTopic> = {
      r: { ...plain, id: 'r', parentId: null, orderKey: 'a0', title: 'Root' },
      f: { ...plain, id: 'f', parentId: 'r', orderKey: 'a0', title: 'Floating topics' },
      g: {
        ...plain,
        id: 'g',
        parentId: null,
        orderKey: 'a1',
        title: 'G',
        floatingPosition: { x: 1, y: 1 },
      },
    };
    const markdown = exportMarkdown({ topics, summaries: {}, rootId: 'r', includeCollapsed: true });
    expect(markdown).toBe('# Root\n\n## Floating topics ##\n\n## Floating topics\n\n### G\n');
    expect(shape(importOutline(markdown))).toEqual([['Root', ['Floating topics']], 'G']);
    const { g: _g, ...withoutFloating } = topics;
    const alone = exportMarkdown({
      topics: withoutFloating,
      summaries: {},
      rootId: 'r',
      includeCollapsed: true,
    });
    expect(alone).toBe('# Root\n\n## Floating topics ##\n');
    expect(shape(importOutline(alone))).toEqual([['Root', ['Floating topics']]]);
  });

  it('round-trips a map with a topic titled like the floating section', () => {
    const base = { note: '', markers: [], labels: [], hyperlink: null, image: null, style: {} };
    const topics: Record<string, SourceTopic> = {
      r: {
        ...base,
        id: 'r',
        parentId: null,
        orderKey: 'a0',
        side: null,
        title: 'Root',
        summaryId: null,
        floatingPosition: null,
      },
      f: {
        ...base,
        id: 'f',
        parentId: 'r',
        orderKey: 'a0',
        side: 'RIGHT',
        title: 'Floating topics',
        summaryId: null,
        floatingPosition: null,
      },
      k: {
        ...base,
        id: 'k',
        parentId: 'f',
        orderKey: 'a0',
        side: null,
        title: 'kid',
        summaryId: null,
        floatingPosition: null,
      },
    };
    const markdown = exportMarkdown({ topics, summaries: {}, rootId: 'r', includeCollapsed: true });
    expect(shape(importOutline(markdown))).toEqual([['Root', [['Floating topics', ['kid']]]]]);
    const branch = exportMarkdown({ topics, summaries: {}, rootId: 'f', includeCollapsed: true });
    expect(shape(importOutline(branch))).toEqual([['Floating topics', ['kid']]]);
  });

  it('round-trips links whose target contains spaces', () => {
    const base = { note: '', markers: [], labels: [], image: null, style: {} };
    const topics: Record<string, SourceTopic> = {
      r: {
        ...base,
        id: 'r',
        parentId: null,
        orderKey: 'a0',
        side: null,
        title: 'Link',
        hyperlink: 'https://a.com/b c\td',
        summaryId: null,
        floatingPosition: null,
      },
    };
    const markdown = exportMarkdown({ topics, summaries: {}, rootId: 'r', includeCollapsed: true });
    expect(importOutline(markdown)[0]).toMatchObject({
      title: 'Link',
      hyperlink: 'https://a.com/b c\td',
    });
  });

  it('accepts a no-break or other Unicode space after a bullet', () => {
    expect(shape(importOutline('•\u00a0One\n\t◦\u2003Two\n-\u00a0Three'))).toEqual([
      ['One', ['Two']],
      'Three',
    ]);
  });

  it('drops nothing from a 500-line pasted document', () => {
    const bullets = ['- ', '* ', '• ', '1. ', '', '+ '];
    const indents = ['', '\t', '  ', '    ', '\t  ', '      '];
    const lines: string[] = [];
    for (let i = 0; i < 500; i++) {
      if (i % 7 === 3) lines.push('');
      lines.push(`${indents[(i * 5) % indents.length]}${bullets[i % bullets.length]}Line ${i}`);
    }
    const titles: string[] = [];
    const walk = (nodes: readonly ImportedNode[]) => {
      for (const node of nodes) {
        titles.push(node.title);
        walk(node.children);
      }
    };
    walk(importOutline(lines.join('\n')));
    expect(titles).toEqual(Array.from({ length: 500 }, (_, i) => `Line ${i}`));
  });

  it('returns nothing for empty text', () => {
    expect(importOutline('')).toEqual([]);
    expect(importOutline(' \n\t\n')).toEqual([]);
  });
});

/** Mulberry32: a small seeded generator, so a failing run can be replayed. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLE_PIECES = [
  '#',
  '*',
  '_',
  '`',
  '1.',
  '2)',
  '\\',
  '[',
  ']',
  '(',
  ')',
  '<br>',
  '<',
  '>',
  '-',
  '+',
  '~',
  '•',
  'Σ',
  '\n',
  ' ',
  'a',
  'Bc',
  'x y',
  '# ',
  '- ',
  '> ',
];

describe('importOutline(exportMarkdown(map)) round trip', () => {
  it('keeps titles, notes, labels, links and the hierarchy (200 seeded runs)', () => {
    for (let run = 0; run < 200; run++) {
      const random = seeded(run + 1);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
      const text = (pieces: number) =>
        Array.from({ length: pieces }, () => pick(TITLE_PIECES)).join('');
      const title = () =>
        random() < 0.05
          ? 'Floating topics'
          : text(Math.floor(random() * 6))
              .replace(/\s+/g, (space) => (space.includes('\n') ? '\n' : ' '))
              .trim();

      const topics: Record<string, SourceTopic> = {};
      const expected = new Map<string, ImportedNode>();
      let count = 0;
      const add = (parentId: string | null, floating: boolean, depth: number): ImportedNode => {
        const id = `t${count++}`;
        const labels =
          random() < 0.2 ? [...new Set([`l${Math.floor(random() * 3)}`, 'tag`x'])] : [];
        const hyperlink = random() < 0.2 ? `https://example.com/${count}?q=(a)` : null;
        const note = random() < 0.2 ? `${text(3)}\n${text(2)}` : '';
        const node: ImportedNode = {
          title: title(),
          ...(note !== '' && { note }),
          ...(hyperlink !== null && { hyperlink }),
          ...(labels.length > 0 && { labels }),
          children: [],
        };
        topics[id] = {
          id,
          parentId,
          orderKey: `a${String(count).padStart(4, '0')}`,
          side: null,
          title: node.title,
          note,
          markers: [],
          labels,
          hyperlink,
          image: null,
          style: {},
          summaryId: null,
          floatingPosition: floating ? { x: count, y: 0 } : null,
        };
        expected.set(id, node);
        const childCount = depth > 6 ? 0 : Math.floor(random() * (depth < 2 ? 4 : 3));
        for (let i = 0; i < childCount; i++) {
          (node.children as ImportedNode[]).push(add(id, false, depth + 1));
        }
        return node;
      };
      const roots = [add(null, false, 0)];
      const floatingCount = Math.floor(random() * 3);
      for (let i = 0; i < floatingCount; i++) roots.push(add(null, true, 0));

      const markdown = exportMarkdown({
        topics,
        summaries: {},
        rootId: 't0',
        includeCollapsed: true,
      });
      const imported = importOutline(markdown);
      expect(imported, `run ${run}:\n${markdown}`).toEqual(roots);
    }
  });
});
