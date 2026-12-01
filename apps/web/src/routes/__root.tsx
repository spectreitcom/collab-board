import type { UserProfile } from '@board/contracts';
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouteContext,
  useRouter,
} from '@tanstack/react-router';
import { type ReactNode, useEffect } from 'react';

import { AppShell } from '~/components/layouts/app-shell';
import { sessionQueryKey, sessionQueryOptions } from '~/features/auth/queries';
import { setSessionExpiredHandler } from '~/services/api-client';
import appCss from '~/styles/app.css?url';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context }): Promise<{ user: UserProfile | null }> => ({
    user: await context.queryClient.ensureQueryData(sessionQueryOptions),
  }),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Board' },
      { name: 'description', content: 'Collaborative whiteboard for teams.' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
    ],
  }),
  component: RootComponent,
});

/** When the API reports that the session can no longer be refreshed, drop it and re-run route guards. */
function useSessionExpiry(queryClient: QueryClient) {
  const router = useRouter();
  useEffect(() => {
    setSessionExpiredHandler(() => {
      queryClient.setQueryData(sessionQueryKey, null);
      void router.invalidate();
    });
    return () => setSessionExpiredHandler(undefined);
  }, [queryClient, router]);
}

/** Marks the document once React has hydrated (used by E2E tests to avoid racing hydration). */
function useHydrationMarker() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
}

function RootComponent() {
  const { user, queryClient } = useRouteContext({ from: '__root__' });
  useSessionExpiry(queryClient);
  useHydrationMarker();

  return (
    <RootDocument>
      <AppShell user={user}>
        <Outlet />
      </AppShell>
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
