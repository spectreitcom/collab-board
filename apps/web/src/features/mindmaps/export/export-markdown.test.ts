import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DownloadModule from '~/lib/download';

import { downloadBlob } from '~/lib/download';

import { useMindMapStore } from '../stores/mindmap-store';
import { seedStructureTestMap } from '../structure-test-map';
import { exportMindMapMarkdown, mindMapMarkdown } from './export-markdown';

vi.mock('~/lib/download', async (importOriginal) => {
  const actual = await importOriginal<typeof DownloadModule>();
  return { ...actual, downloadBlob: vi.fn() };
});

describe('mind map Markdown export', () => {
  beforeEach(() => {
    useMindMapStore.getState().reset();
    seedStructureTestMap();
  });
  afterEach(() => vi.mocked(downloadBlob).mockClear());

  it('exports the whole map with the floating topics', () => {
    const markdown = mindMapMarkdown('map', true)!;
    expect(markdown.startsWith('# Central\n')).toBe(true);
    expect(markdown).toContain('## Alpha');
    expect(markdown).toContain('## Floating topics');
    expect(markdown).toContain('### Loose');
  });

  it('exports the selected branch, or nothing without a selection', () => {
    expect(mindMapMarkdown('branch', true)).toBeNull();
    useMindMapStore.setState({ selection: ['a'], primary: 'a' });
    const markdown = mindMapMarkdown('branch', true)!;
    expect(markdown.startsWith('# Alpha\n')).toBe(true);
    expect(markdown).toContain('A1');
    expect(markdown).not.toContain('Beta');
    expect(markdown).not.toContain('Loose');
  });

  it('leaves folded branches out unless they are included', () => {
    useMindMapStore.setState({ collapsed: new Set(['a']) });
    expect(mindMapMarkdown('map', false)).not.toContain('A1');
    expect(mindMapMarkdown('map', true)).toContain('A1');
  });

  it('downloads a .md file named after the board', async () => {
    expect(exportMindMapMarkdown('map', { boardName: 'Q4 / Plan', includeCollapsed: true })).toBe(
      true,
    );
    const [blob, name] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(name).toBe('Q4 Plan.md');
    expect(blob.type).toBe('text/markdown;charset=utf-8');
    expect(await blob.text()).toBe(mindMapMarkdown('map', true));
  });
  it('exports the whole map while focused on a branch', () => {
    useMindMapStore.getState().enterFocus('a');
    const markdown = mindMapMarkdown('map', true)!;
    expect(markdown.startsWith('# Central\n')).toBe(true);
    expect(markdown).toContain('## Beta');
    expect(markdown).toContain('### Loose');
  });
});
