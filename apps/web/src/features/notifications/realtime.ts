import { ApiError } from '@board/api-client';
import {
  NOTIFICATIONS_NAMESPACE,
  type Notification,
  type NotificationCreated,
  type NotificationsChanged,
  REALTIME_PATH,
  ServerEvent,
} from '@board/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';

import { usersApi } from '~/services/api-client';

import { applyChanged, applyCreated } from './cache';
import { notificationKeys } from './queries';

/** Backoff before re-authenticating after the handshake was rejected (same schedule as the board session). */
const REAUTH_DELAYS_MS = [500, 2_000, 5_000, 15_000, 30_000];

/**
 * App-wide connection to the `/notifications` namespace (spec 17). Browser only; returns the disconnect function.
 * Every reconnect refetches, so events missed while offline are recovered. The handshake uses the short-lived access
 * cookie: when it is rejected as unauthenticated the cookie is refreshed (`usersApi.me()`) and the socket reconnects,
 * with bounded backoff; if refreshing fails the user is logged out and retrying stops.
 */
export function connectNotifications(
  qc: QueryClient,
  onCreated?: (notification: Notification) => void,
): () => void {
  const socket = io(window.location.origin + NOTIFICATIONS_NAMESPACE, {
    path: REALTIME_PATH,
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionDelayMax: 3_000,
  });
  // The first connect needs no refetch (queries load on their own); reconnects may have missed events.
  socket.io.on('reconnect', () => void qc.invalidateQueries({ queryKey: notificationKeys.all }));
  socket.on(ServerEvent.notificationCreated, (payload: NotificationCreated) => {
    applyCreated(qc, payload);
    onCreated?.(payload.notification);
  });
  socket.on(ServerEvent.notificationsChanged, (payload: NotificationsChanged) =>
    applyChanged(qc, payload),
  );

  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  function reauthenticate(): void {
    if (timer || closed) return;
    const delay = REAUTH_DELAYS_MS[Math.min(attempt, REAUTH_DELAYS_MS.length - 1)]!;
    attempt += 1;
    timer = setTimeout(() => {
      timer = null;
      usersApi.me().then(
        () => {
          if (!closed) socket.connect();
        },
        (error: unknown) => {
          // A refused refresh means the user is logged out: stop. Anything else (network) is retried.
          if (!(error instanceof ApiError && error.status === 401)) reauthenticate();
        },
      );
    }, delay);
  }
  // Socket.IO does not retry after a namespace middleware rejection, so an expired access cookie needs a refresh first.
  // `io server disconnect` (session revoked, logout) is deliberately not retried.
  socket.on('connect', () => {
    attempt = 0;
  });
  socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
    if (error.data?.code === 'UNAUTHENTICATED') reauthenticate();
  });
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    socket.removeAllListeners();
    socket.disconnect();
  };
}
