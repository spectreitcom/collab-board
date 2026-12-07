import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useShowComments } from './show-comments';

describe('useShowComments', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to showing comments', () => {
    expect(renderHook(() => useShowComments()).result.current[0]).toBe(true);
  });

  it('remembers the choice in board.showComments', () => {
    const { result } = renderHook(() => useShowComments());
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(localStorage.getItem('board.showComments')).toBe('0');
    expect(renderHook(() => useShowComments()).result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(localStorage.getItem('board.showComments')).toBe('1');
  });
});
