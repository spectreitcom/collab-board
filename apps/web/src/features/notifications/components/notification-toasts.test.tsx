import type { Notification } from '@board/contracts';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationToasts } from './notification-toasts';
import { MAX_TOASTS, TOAST_DURATION_MS, useNotificationToasts } from './use-notification-toasts';

const make = (id: string): Notification => ({
  id,
  read: false,
  createdAt: '2026-12-07T10:00:00.000Z',
  actor: { id: 'u1', displayName: 'Ada' },
  type: 'BOARD_PERMISSION_CHANGED',
  data: { boardId: 'b1', boardName: `Board ${id}`, role: 'EDITOR' },
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('notification toasts', () => {
  it('keeps at most three, dropping the oldest', () => {
    const { result } = renderHook(() => useNotificationToasts());
    act(() => ['1', '2', '3', '4'].forEach((id) => result.current.push(make(id))));
    expect(result.current.toasts.map((t) => t.id)).toEqual(['2', '3', '4']);
    expect(MAX_TOASTS).toBe(3);
  });

  it('shows the notification text and dismisses after 5 seconds', () => {
    const onDismiss = vi.fn();
    render(<NotificationToasts toasts={[make('1')]} onDismiss={onDismiss} />);
    expect(screen.getByText('You are now an Editor on "Board 1"')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledWith('1');
  });

  it('does not dismiss after unmount', () => {
    const onDismiss = vi.fn();
    const { unmount } = render(<NotificationToasts toasts={[make('1')]} onDismiss={onDismiss} />);
    unmount();
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS * 2);
    });
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
