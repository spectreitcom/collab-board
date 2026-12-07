import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { notificationKeys } from './queries';
import { NotificationToasts } from './components/notification-toasts';
import { useNotificationToasts } from './components/use-notification-toasts';
import { useNotificationsSocket } from './use-notifications-socket';

/**
 * Keeps the live notifications socket open while a signed-in user is in the app and shows a toast for each
 * notification that arrives. Mount it with `key={userId}`: a different user gets a fresh socket and an empty
 * notification cache.
 */
export function NotificationsLive({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useNotificationToasts();
  useNotificationsSocket(push);
  useEffect(
    () => () => {
      void userId;
      qc.removeQueries({ queryKey: notificationKeys.all });
    },
    [qc, userId],
  );
  return <NotificationToasts toasts={toasts} onDismiss={dismiss} />;
}
