import { AUTH_COOKIES, CSRF_HEADER } from '@board/contracts';
import { AUTH_PATHS, createAuthApi, createHttpClient, createUsersApi } from '@board/api-client';

import { resolveApiBaseUrl } from '~/lib/api-base-url';
import { readBrowserCookie } from '~/lib/cookies';

let onSessionExpired: (() => void) | undefined;

/** Registered by the app shell: what to do when the session can no longer be refreshed. */
export function setSessionExpiredHandler(handler: (() => void) | undefined): void {
  onSessionExpired = handler;
}

/** Minimal client used only to obtain a CSRF token (no CSRF/refresh logic itself). */
const bootstrapClient = createHttpClient({ baseUrl: resolveApiBaseUrl() });

async function csrfToken(): Promise<string | null> {
  return (
    readBrowserCookie(AUTH_COOKIES.csrfToken) ??
    (await createAuthApi(bootstrapClient).csrf()).csrfToken
  );
}

/**
 * Browser HTTP client: session cookies are sent automatically, CSRF token added to state-changing
 * requests, expired access tokens refreshed transparently (ADR-014).
 */
export const apiClient = createHttpClient({
  baseUrl: resolveApiBaseUrl(),
  csrf: { header: CSRF_HEADER, getToken: csrfToken },
  refresh: { path: AUTH_PATHS.refresh, onExpired: () => onSessionExpired?.() },
});

export const authApi = createAuthApi(apiClient);
export const usersApi = createUsersApi(apiClient);
