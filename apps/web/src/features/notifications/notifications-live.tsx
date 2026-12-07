import { useNotificationsSocket } from './use-notifications-socket';

/** Renders nothing; keeps the live notifications socket open while a signed-in user is in the app. */
export function NotificationsLive(): null {
  useNotificationsSocket();
  return null;
}
