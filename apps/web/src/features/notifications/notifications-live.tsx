import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { notificationKeys } from './queries';
import { useNotificationsSocket } from './use-notifications-socket';

/**
 * Renders nothing; keeps the live notifications socket open while a signed-in user is in the app. Mount it with
 * `key={userId}`: a different user gets a fresh socket and an empty notification cache.
 */
export function NotificationsLive({ userId }: { userId: string }): null {
  const qc = useQueryClient();
  useNotificationsSocket();
  useEffect(
    () => () => {
      void userId;
      qc.removeQueries({ queryKey: notificationKeys.all });
    },
    [qc, userId],
  );
  return null;
}
