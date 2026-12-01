import type { UserProfile } from '@board/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { safeRedirect } from '~/lib/safe-redirect';
import { authApi } from '~/services/api-client';

import { sessionQueryKey } from './queries';

/** After login/registration: store the user, re-run route guards, go to the requested page. */
export function useCompleteSignIn() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(
    async (user: UserProfile, redirect: unknown) => {
      queryClient.setQueryData(sessionQueryKey, user);
      await router.invalidate();
      await navigate({ href: safeRedirect(redirect), replace: true });
    },
    [queryClient, router, navigate],
  );
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      queryClient.clear();
      queryClient.setQueryData(sessionQueryKey, null);
      await router.invalidate();
      await navigate({ to: '/login', replace: true });
    }
  }, [queryClient, router, navigate]);
}
