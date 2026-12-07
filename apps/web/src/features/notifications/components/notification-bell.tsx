import { Button } from '@board/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@board/ui/components/popover';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useState } from 'react';

import { notificationsApi } from '~/services/api-client';

import { applyLocalReadAll } from '../cache';
import { NotificationItem } from './notification-item';
import { notificationKeys, notificationsInfiniteQuery, unreadCountQuery } from '../queries';

/** Bell with the unread badge; opens the list of notifications. Rendered in every header a signed-in user sees. */
export function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const count = useQuery(unreadCountQuery()).data?.count ?? 0;
  const list = useInfiniteQuery({ ...notificationsInfiniteQuery(false), enabled: open });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onMutate: () => applyLocalReadAll(qc),
    onError: () => void qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="relative"
          aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
        >
          <Bell aria-hidden />
          {count > 0 ? (
            <span
              data-testid="notification-badge"
              className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground"
            >
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-1rem)]" aria-label="Notifications">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <Button
            variant="ghost"
            size="sm"
            disabled={count === 0 || markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            Mark all as read
          </Button>
        </div>
        {list.isError ? (
          <p role="alert" className="px-3 py-6 text-center text-muted-foreground">
            Notifications could not be loaded.{' '}
            <button type="button" className="underline" onClick={() => void list.refetch()}>
              Try again
            </button>
          </p>
        ) : list.isPending ? (
          <p className="px-3 py-6 text-center text-muted-foreground">Loading…</p>
        ) : items.length === 0 ? (
          <p className="px-3 py-6 text-center text-muted-foreground">You&apos;re all caught up</p>
        ) : (
          <ul className="max-h-96 overflow-y-auto" aria-label="Notifications list">
            {items.map((n) => (
              <NotificationItem key={n.id} notification={n} onNavigate={() => setOpen(false)} />
            ))}
            {list.hasNextPage ? (
              <li className="p-2 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                </Button>
              </li>
            ) : null}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
