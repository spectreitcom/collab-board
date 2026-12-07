import type { Notification } from '@board/contracts';
import { useCallback, useState } from 'react';

export const TOAST_DURATION_MS = 5_000;
export const MAX_TOASTS = 3;

/** The stack of live-notification toasts: newest last, at most `MAX_TOASTS`, each gone after 5 s. */
export function useNotificationToasts(): {
  toasts: readonly Notification[];
  push: (notification: Notification) => void;
  dismiss: (id: string) => void;
} {
  const [toasts, setToasts] = useState<readonly Notification[]>([]);
  const push = useCallback((notification: Notification) => {
    setToasts((current) =>
      [...current.filter((t) => t.id !== notification.id), notification].slice(-MAX_TOASTS),
    );
  }, []);
  const dismiss = useCallback(
    (id: string) => setToasts((current) => current.filter((t) => t.id !== id)),
    [],
  );
  return { toasts, push, dismiss };
}
