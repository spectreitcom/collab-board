import type { Notification } from '@board/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { connectNotifications } from './realtime';

/**
 * Keeps the notification caches live over one socket for as long as the component is mounted. Effects never run during
 * SSR, so no socket is opened on the server. `onCreated` (latest value is used) fires for each live notification.
 */
export function useNotificationsSocket(onCreated?: (notification: Notification) => void): void {
  const qc = useQueryClient();
  const handler = useRef(onCreated);
  useEffect(() => {
    handler.current = onCreated;
  });
  useEffect(() => connectNotifications(qc, (n) => handler.current?.(n)), [qc]);
}
