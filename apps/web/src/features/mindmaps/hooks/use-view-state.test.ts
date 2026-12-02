import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMindMapStore } from '../stores/mindmap-store';
import { BOARD, SESSION, snapshot, topic } from '../test-fixtures';
import { VIEW_STATE_DEBOUNCE_MS, useViewState } from './use-view-state';

describe('useViewState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useMindMapStore
      .getState()
      .start(SESSION, snapshot([topic('a', BOARD), topic('b', BOARD, 'a1')]), ['b']);
  });
  afterEach(() => {
    vi.useRealTimers();
    useMindMapStore.getState().reset();
  });

  it('saves the folded topics once, a second after the last toggle', () => {
    const save = vi.fn(() => Promise.resolve());
    renderHook(() => useViewState(BOARD, save));
    expect(save).not.toHaveBeenCalled();

    act(() => useMindMapStore.getState().toggleCollapsed('a'));
    vi.advanceTimersByTime(VIEW_STATE_DEBOUNCE_MS - 1);
    act(() => useMindMapStore.getState().toggleCollapsed('b'));
    vi.advanceTimersByTime(VIEW_STATE_DEBOUNCE_MS - 1);
    expect(save).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(BOARD, { collapsed: ['a'] });
  });

  it('sends a pending change when the editor closes', () => {
    const save = vi.fn(() => Promise.resolve());
    const { unmount } = renderHook(() => useViewState(BOARD, save));
    act(() => useMindMapStore.getState().expandAll());
    unmount();
    expect(save).toHaveBeenCalledExactlyOnceWith(BOARD, { collapsed: [] });
  });

  it('ignores edits and selection changes', () => {
    const save = vi.fn(() => Promise.resolve());
    renderHook(() => useViewState(BOARD, save));
    act(() => useMindMapStore.getState().select(['a'], 'a'));
    act(() => useMindMapStore.getState().rename('a', 'Renamed'));
    vi.advanceTimersByTime(VIEW_STATE_DEBOUNCE_MS * 2);
    expect(save).not.toHaveBeenCalled();
  });
});
