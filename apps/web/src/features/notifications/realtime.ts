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

import { applyChanged, applyCreated } from './cache';
import { notificationKeys } from './queries';

/**
 * App-wide connection to the `/notifications` namespace (spec 17). Browser only; returns the disconnect function.
 * Every reconnect refetches, so events missed while offline are recovered.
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
  return () => {
    socket.removeAllListeners();
    socket.disconnect();
  };
}
