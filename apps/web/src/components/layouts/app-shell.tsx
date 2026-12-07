import type { UserProfile } from '@board/contracts';
import { Link, useMatches } from '@tanstack/react-router';
import { LayoutGrid } from 'lucide-react';
import type { ReactNode } from 'react';

import { NotificationsLive } from '~/features/notifications/notifications-live';
import { UserMenu } from '~/features/auth/components/user-menu';
import '~/lib/route-static-data';

export function AppShell({ user, children }: { user: UserProfile | null; children: ReactNode }) {
  const fullscreen = useMatches({
    select: (matches) => matches.some((m) => m.staticData.fullscreen),
  });
  if (fullscreen) {
    return (
      <main className="h-dvh overflow-hidden">
        {user && <NotificationsLive />}
        {children}
      </main>
    );
  }
  return (
    <div className="flex min-h-dvh flex-col">
      {user && <NotificationsLive />}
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
          <UserMenu user={user} />
        </div>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
