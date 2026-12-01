import { queryOptions } from '@tanstack/react-query';

import { usersApi } from '~/services/api-client';

import { fetchSession } from './server/session';

export const sessionQueryKey = ['auth', 'session'] as const;

/** The signed-in user, or null. Seeded during SSR and reused on the client. */
export const sessionQueryOptions = queryOptions({
  queryKey: sessionQueryKey,
  queryFn: () => fetchSession(),
  staleTime: 5 * 60_000,
});

export const userSessionsQueryOptions = queryOptions({
  queryKey: ['auth', 'sessions'],
  queryFn: () => usersApi.sessions(),
});
