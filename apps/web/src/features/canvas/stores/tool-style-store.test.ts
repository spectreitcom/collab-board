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
});
