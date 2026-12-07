import type { UserProfile } from '@board/contracts';
import { Link, useMatches } from '@tanstack/react-router';
import { LayoutGrid } from 'lucide-react';
import type { ReactNode } from 'react';

import { UserMenu } from '~/features/auth/components/user-menu';
import { NotificationBell } from '~/features/notifications/components/notification-bell';
import { NotificationsLive } from '~/features/notifications/notifications-live';
import '~/lib/route-static-data';

export function AppShell({ user, children }: { user: UserProfile | null; children: ReactNode }) {
  const fullscreen = useMatches({
    select: (matches) => matches.some((m) => m.staticData.fullscreen),
  });
  // The socket sits at a fixed position so it survives navigation between fullscreen and regular layouts.
  const live = user ? <NotificationsLive key={user.id} userId={user.id} /> : null;
  if (fullscreen) {
    return (
      <>
        {live}
        <main className="h-dvh overflow-hidden">{children}</main>
      </>
    );
  }
  return (
    <>
      {live}
      <div className="flex min-h-dvh flex-col">
        <header className="border-b">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4">
            <Link
              to={user ? '/dashboard' : '/'}
              className="flex items-center gap-2 font-semibold tracking-tight"
            >
              <span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
                <LayoutGrid className="size-4" aria-hidden />
              </span>
              Board
            </Link>
            <div className="flex items-center gap-1">
              {user ? <NotificationBell /> : null}
              <UserMenu user={user} />
            </div>
          </div>
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
      </div>
    </>
  );
}
