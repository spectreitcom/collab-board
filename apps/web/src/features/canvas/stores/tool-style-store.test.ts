import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('tool style store', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('remembers tool styles across editor sessions', async () => {
    const first = await import('./tool-style-store');
    first.useToolStyleStore.getState().setStroke('pen', { color: '#2563eb' });
    first.useToolStyleStore.getState().setText({ fontWeight: 'bold' });
    vi.resetModules();
    const second = await import('./tool-style-store');
    const state = second.useToolStyleStore.getState();
    expect(state.pen).toEqual({ color: '#2563eb', width: 3 });
    expect(state.text.fontWeight).toBe('bold');
  });

  it('falls back to the defaults when the stored value is invalid', async () => {
    localStorage.setItem('board.toolStyles', JSON.stringify({ pen: { color: 'red' } }));
    const { useToolStyleStore } = await import('./tool-style-store');
    expect(useToolStyleStore.getState().pen.color).toBe('#111827');
  });

  it('remembers the last flowchart symbol', async () => {
    const first = await import('./tool-style-store');
    expect(first.useToolStyleStore.getState().flowchartTool).toBe('terminator');
    first.useToolStyleStore.getState().setFlowchartTool('preparation');
    vi.resetModules();
    const second = await import('./tool-style-store');
    expect(second.useToolStyleStore.getState().flowchartTool).toBe('preparation');
  });

  it('loads styles stored before the flowchart symbol existed', async () => {
    const first = await import('./tool-style-store');
    first.useToolStyleStore.getState().setStroke('pen', { color: '#2563eb' });
    const { flowchartTool: _omit, ...old } = JSON.parse(
      localStorage.getItem('board.toolStyles') ?? '{}',
    ) as Record<string, unknown>;
    localStorage.setItem('board.toolStyles', JSON.stringify(old));
    vi.resetModules();
    const second = await import('./tool-style-store');
    expect(second.useToolStyleStore.getState().pen.color).toBe('#2563eb');
    expect(second.useToolStyleStore.getState().flowchartTool).toBe('terminator');
  });

  it('keeps the other styles when only the stored flowchart symbol is unknown', async () => {
    const first = await import('./tool-style-store');
    first.useToolStyleStore.getState().setStroke('pen', { color: '#2563eb' });
    const stored = JSON.parse(localStorage.getItem('board.toolStyles') ?? '{}') as object;
    localStorage.setItem('board.toolStyles', JSON.stringify({ ...stored, flowchartTool: 'bogus' }));
    vi.resetModules();
    const second = await import('./tool-style-store');
    expect(second.useToolStyleStore.getState().pen.color).toBe('#2563eb');
    expect(second.useToolStyleStore.getState().flowchartTool).toBe('terminator');
  });
});
