import { ApiError } from '@board/api-client';
import type { Notification } from '@board/contracts';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;
const sockets: {
  handlers: Map<string, Handler>;
  managerHandlers: Map<string, Handler>;
  disconnect: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
}[] = [];

vi.mock('socket.io-client', () => ({
  io: () => {
    const handlers = new Map<string, Handler>();
    const managerHandlers = new Map<string, Handler>();
    const socket = {
      handlers,
      managerHandlers,
      disconnect: vi.fn(),
      connect: vi.fn(),
      on: (e: string, h: Handler) => handlers.set(e, h),
      removeAllListeners: vi.fn(),
      io: { on: (e: string, h: Handler) => managerHandlers.set(e, h) },
    };
    sockets.push(socket);
    return socket;
  },
}));

const me = vi.fn();
vi.mock('~/services/api-client', () => ({ usersApi: { me } }));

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
    me.mockReset();
    vi.useRealTimers();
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
    sockets[0]?.handlers.get('connect')?.();
    expect(spy).not.toHaveBeenCalled();
    sockets[0]?.managerHandlers.get('reconnect')?.();
    expect(spy).toHaveBeenCalledWith({ queryKey: notificationKeys.all });
  });

  it('disconnects on cleanup', () => {
    const disconnect = connectNotifications(new QueryClient());
    disconnect();
    expect(sockets[0]?.disconnect).toHaveBeenCalled();
  });

  describe('re-authentication', () => {
    const unauthenticated = Object.assign(new Error('unauthenticated'), {
      data: { code: 'UNAUTHENTICATED' },
    });

    it('refreshes the session and reconnects after an UNAUTHENTICATED handshake', async () => {
      vi.useFakeTimers();
      me.mockResolvedValue({});
      connectNotifications(new QueryClient());
      sockets[0]?.handlers.get('connect_error')?.(unauthenticated);
      expect(me).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(500);
      expect(me).toHaveBeenCalledTimes(1);
      expect(sockets[0]?.connect).toHaveBeenCalledTimes(1);
    });

    it('ignores other connection errors', async () => {
      vi.useFakeTimers();
      connectNotifications(new QueryClient());
      sockets[0]?.handlers.get('connect_error')?.(new Error('xhr poll error'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(me).not.toHaveBeenCalled();
    });

    it('stops when the refresh is refused', async () => {
      vi.useFakeTimers();
      me.mockRejectedValue(new ApiError(401, 'UNAUTHENTICATED', 'x', []));
      connectNotifications(new QueryClient());
      sockets[0]?.handlers.get('connect_error')?.(unauthenticated);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(me).toHaveBeenCalledTimes(1);
      expect(sockets[0]?.connect).not.toHaveBeenCalled();
    });

    it('backs off and retries while the refresh fails for network reasons', async () => {
      vi.useFakeTimers();
      me.mockRejectedValueOnce(new TypeError('network')).mockResolvedValue({});
      connectNotifications(new QueryClient());
      sockets[0]?.handlers.get('connect_error')?.(unauthenticated);
      await vi.advanceTimersByTimeAsync(500);
      expect(me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_999);
      expect(me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(me).toHaveBeenCalledTimes(2);
      expect(sockets[0]?.connect).toHaveBeenCalledTimes(1);
    });

    it('does not reconnect after a server disconnect or cleanup', async () => {
      vi.useFakeTimers();
      me.mockResolvedValue({});
      const disconnect = connectNotifications(new QueryClient());
      sockets[0]?.handlers.get('disconnect')?.('io server disconnect');
      sockets[0]?.handlers.get('connect_error')?.(unauthenticated);
      disconnect();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(me).not.toHaveBeenCalled();
      expect(sockets[0]?.connect).not.toHaveBeenCalled();
    });
  });
});
