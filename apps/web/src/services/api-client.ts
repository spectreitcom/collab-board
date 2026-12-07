import { AUTH_COOKIES, CSRF_HEADER } from '@board/contracts';
import {
  AUTH_PATHS,
  createAuthApi,
  createAssetsApi,
  createBoardsApi,
  createCanvasApi,
  createCommentsApi,
  createHttpClient,
  createMindMapsApi,
  createNotificationsApi,
  createUsersApi,
  createWorkspacesApi,
} from '@board/api-client';
import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequest, getRequestHeader } from '@tanstack/react-start/server';

import { refreshedRequestCookies } from '~/features/auth/server/request-cookies';
import { resolveApiBaseUrl } from '~/lib/api-base-url';
import { readBrowserCookie } from '~/lib/cookies';

let onSessionExpired: (() => void) | undefined;

/** Registered by the app shell: what to do when the session can no longer be refreshed. */
export function setSessionExpiredHandler(handler: (() => void) | undefined): void {
  onSessionExpired = handler;
}

/**
 * During SSR, API calls act on behalf of the browser: forward its cookies (or the ones rotated earlier in this request).
 * In the browser, cookies are sent automatically.
 */
const forwardedHeaders = createIsomorphicFn()
  .server((): HeadersInit | undefined => {
    // Outside the TanStack Start compiler (unit tests) the server branch is the default; browsers forward nothing.
    if (!import.meta.env.SSR) return undefined;
    const cookie = refreshedRequestCookies.get(getRequest()) ?? getRequestHeader('cookie');
    return cookie ? { cookie } : undefined;
  })
  .client((): HeadersInit | undefined => undefined);

/** Minimal client used only to obtain a CSRF token (no CSRF/refresh logic itself). */
const bootstrapClient = createHttpClient({ baseUrl: resolveApiBaseUrl() });

async function csrfToken(): Promise<string | null> {
  return (
    readBrowserCookie(AUTH_COOKIES.csrfToken) ??
    (await createAuthApi(bootstrapClient).csrf()).csrfToken
  );
}

/**
 * Isomorphic HTTP client (ADR-014): CSRF token on state-changing requests and transparent session refresh in the
 * browser; cookie forwarding during SSR (the session is refreshed on the server by `fetchSession` only).
 */
export const apiClient = createHttpClient({
  baseUrl: resolveApiBaseUrl(),
  headers: forwardedHeaders,
  csrf: { header: CSRF_HEADER, getToken: csrfToken },
  refresh: import.meta.env.SSR
    ? undefined
    : { path: AUTH_PATHS.refresh, onExpired: () => onSessionExpired?.() },
});

export const authApi = createAuthApi(apiClient);
export const usersApi = createUsersApi(apiClient);
export const workspacesApi = createWorkspacesApi(apiClient);
export const boardsApi = createBoardsApi(apiClient);
export const assetsApi = createAssetsApi(apiClient);
export const canvasApi = createCanvasApi(apiClient);
export const mindMapsApi = createMindMapsApi(apiClient);
export const notificationsApi = createNotificationsApi(apiClient);
export const commentsApi = createCommentsApi(apiClient);
