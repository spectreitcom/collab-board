import type {
  Notification,
  NotificationCreated,
  NotificationList,
  NotificationsChanged,
  UnreadNotificationsCount,
} from '@board/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { notificationKeys } from './queries';

type ListData = InfiniteData<NotificationList, string | undefined>;

function mapPages(
  data: ListData | undefined,
  fn: (page: NotificationList, index: number) => NotificationList,
): ListData | undefined {
  return data && { ...data, pages: data.pages.map(fn) };
}

function setCount(qc: QueryClient, count: number): void {
  qc.setQueryData<UnreadNotificationsCount>(notificationKeys.unreadCount(), { count });
}

/** A notification arrived live: show it at the top of the loaded lists and take the server's count. */
export function applyCreated(qc: QueryClient, payload: NotificationCreated): void {
  const { notification, unreadCount } = payload;
  qc.setQueriesData<ListData>({ queryKey: notificationKeys.lists() }, (data) =>
    mapPages(data, (page, index) => {
      if (index !== 0)
        return { ...page, items: page.items.filter((n) => n.id !== notification.id) };
      const rest = page.items.filter((n) => n.id !== notification.id);
      return { ...page, items: [notification, ...rest] };
    }),
  );
  setCount(qc, unreadCount);
}

/** Read or deleted elsewhere: take the count and refetch the lists. */
export function applyChanged(qc: QueryClient, payload: NotificationsChanged): void {
  setCount(qc, payload.unreadCount);
  void qc.invalidateQueries({ queryKey: notificationKeys.lists() });
}

/** Optimistic: one notification marked read (unread-only lists drop it). */
export function applyLocalRead(qc: QueryClient, id: string): void {
  let wasUnread = false;
  qc.setQueriesData<ListData>({ queryKey: notificationKeys.lists() }, (data) => {
    if (data?.pages.some((p) => p.items.some((n) => n.id === id && !n.read))) wasUnread = true;
    return mapPages(data, (page) => ({
      ...page,
      items: page.items.map((n): Notification => (n.id === id ? { ...n, read: true } : n)),
    }));
  });
  // Unread-only lists should not keep read items.
  qc.setQueryData<ListData>(notificationKeys.list(true), (data) =>
    mapPages(data, (page) => ({ ...page, items: page.items.filter((n) => n.id !== id) })),
  );
  if (wasUnread) {
    qc.setQueryData<UnreadNotificationsCount>(notificationKeys.unreadCount(), (c) =>
      c ? { count: Math.max(0, c.count - 1) } : c,
    );
  }
}

/** Optimistic: everything marked read. */
export function applyLocalReadAll(qc: QueryClient): void {
  qc.setQueriesData<ListData>({ queryKey: notificationKeys.lists() }, (data) =>
    mapPages(data, (page) => ({
      ...page,
      items: page.items.map((n): Notification => ({ ...n, read: true })),
    })),
  );
  qc.setQueryData<ListData>(notificationKeys.list(true), (data) =>
    mapPages(data, (page) => ({ ...page, items: [] })),
  );
  setCount(qc, 0);
}
