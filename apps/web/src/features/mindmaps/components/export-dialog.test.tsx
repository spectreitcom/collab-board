import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DownloadModule from '~/lib/download';

import { exportMindMapMarkdown } from '../export/export-markdown';
import { exportMindMapPng } from '../export/export-mindmap-png';
import { useMindMapStore } from '../stores/mindmap-store';
import { seedStructureTestMap } from '../structure-test-map';
import { MindMapExportDialog } from './export-dialog';

vi.mock('../export/export-mindmap-png', () => ({ exportMindMapPng: vi.fn() }));
vi.mock('../export/export-markdown', () => ({ exportMindMapMarkdown: vi.fn(() => true) }));
vi.mock('~/lib/download', async (importOriginal) => {
  const actual = await importOriginal<typeof DownloadModule>();
  return { ...actual, downloadBlob: vi.fn() };
});

function renderDialog(onOpenChange = vi.fn()) {
  render(<MindMapExportDialog boardName="Roadmap" open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

describe('MindMapExportDialog', () => {
  beforeEach(() => {
    useMindMapStore.getState().reset();
    seedStructureTestMap();
    vi.mocked(exportMindMapPng).mockResolvedValue({
      blob: new Blob(['png']),
      width: 400,
      height: 300,
      downscaled: false,
    });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('exports the whole map as PNG with the chosen options, and closes', async () => {
    const onOpenChange = renderDialog();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /Selected branch/ }).disabled).toBe(
      true,
    );
    fireEvent.change(screen.getByLabelText('Resolution'), { target: { value: '3' } });
    fireEvent.click(screen.getByLabelText('Transparent background'));
    fireEvent.click(screen.getByLabelText('Include collapsed branches'));
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(exportMindMapPng).toHaveBeenCalledWith({
      scope: 'map',
      scale: 3,
      transparent: true,
      expandAll: false,
    });
  });

  it('reports a reduced resolution and stays open', async () => {
    vi.mocked(exportMindMapPng).mockResolvedValue({
      blob: new Blob(['png']),
      width: 8192,
      height: 100,
      downscaled: true,
    });
    const onOpenChange = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    expect(await screen.findByText(/8192 × 100 px/)).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('shows the failure message and stays open when the PNG export fails', async () => {
    vi.mocked(exportMindMapPng).mockRejectedValue(
      new Error('The export scene did not render in time'),
    );
    const onOpenChange = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    expect(await screen.findByText('The export failed. Try a lower resolution.')).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('exports the selected branch as Markdown without the PNG options', async () => {
    useMindMapStore.setState({ selection: ['a'], primary: 'a' });
    const onOpenChange = renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: 'Markdown' }));
    expect(screen.queryByLabelText('Resolution')).toBeNull();
    expect(screen.queryByLabelText('Transparent background')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Selected branch/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(exportMindMapMarkdown).toHaveBeenCalledWith('branch', {
      boardName: 'Roadmap',
      includeCollapsed: true,
    });
  });

  it('falls back to the whole map when the selection goes away', async () => {
    useMindMapStore.setState({ selection: ['a'], primary: 'a' });
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Selected branch/ }));
    useMindMapStore.setState({ selection: [], primary: null });
    await waitFor(() =>
      expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Entire map' }).checked).toBe(
        true,
      ),
    );
  });
});
