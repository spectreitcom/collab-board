import type { Notification } from '@board/contracts';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;
const sockets: {
  handlers: Map<string, Handler>;
  managerHandlers: Map<string, Handler>;
  disconnect: ReturnType<typeof vi.fn>;
}[] = [];

vi.mock('socket.io-client', () => ({
  io: () => {
    const handlers = new Map<string, Handler>();
    const managerHandlers = new Map<string, Handler>();
    const socket = {
      handlers,
      managerHandlers,
      disconnect: vi.fn(),
      on: (e: string, h: Handler) => handlers.set(e, h),
      removeAllListeners: vi.fn(),
      io: { on: (e: string, h: Handler) => managerHandlers.set(e, h) },
    };
    sockets.push(socket);
    return socket;
  },
}));

const { connectNotifications } = await import('./realtime');
const { notificationKeys } = await import('./queries');

const notification: Notification = {
  id: 'n1',
  read: false,
  createdAt: '2026-12-07T10:00:00.000Z',
  actor: null,
  type: 'BOARD_PERMISSION_CHANGED',
  data: { boardId: 'b', boardName: 'Board', role: 'EDITOR' },
};

describe('connectNotifications', () => {
  beforeEach(() => {
    sockets.length = 0;
  });

  it('invokes onCreated and updates the count', () => {
    const qc = new QueryClient();
    const onCreated = vi.fn();
    connectNotifications(qc, onCreated);
    sockets[0]?.handlers.get('notification:created')?.({ notification, unreadCount: 5 });
    expect(onCreated).toHaveBeenCalledWith(notification);
    expect(qc.getQueryData(notificationKeys.unreadCount())).toEqual({ count: 5 });
  });

  it('invalidates on reconnect only', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    connectNotifications(qc);
    expect(sockets[0]?.handlers.has('connect')).toBe(false);
    sockets[0]?.managerHandlers.get('reconnect')?.();
    expect(spy).toHaveBeenCalledWith({ queryKey: notificationKeys.all });
  });

  it('disconnects on cleanup', () => {
    const disconnect = connectNotifications(new QueryClient());
    disconnect();
    expect(sockets[0]?.disconnect).toHaveBeenCalled();
  });
});
