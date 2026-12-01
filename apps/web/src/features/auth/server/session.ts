import { AUTH_COOKIES, CSRF_HEADER, type UserProfile, UserProfileSchema } from '@board/contracts';
import { createServerFn } from '@tanstack/react-start';
import { appendResponseHeader, getRequest, getRequestHeader } from '@tanstack/react-start/server';

import { resolveApiBaseUrl } from '~/lib/api-base-url';
import { parseCookies } from '~/lib/cookies';

import { refreshedRequestCookies } from './request-cookies';

/** Applies `Set-Cookie` headers to a `Cookie` header, so the retry uses the rotated tokens. */
function applySetCookies(cookieHeader: string, setCookies: string[]): string {
  const cookies = parseCookies(cookieHeader);
  for (const setCookie of setCookies) {
    const [pair = '', ...attributes] = setCookie.split(';');
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const expired = attributes.some(
      (a) => /^\s*expires=thu, 01 jan 1970/i.test(a) || /^\s*max-age=0\b/i.test(a),
    );
    if (expired) cookies.delete(name);
    else cookies.set(name, decodeURIComponent(pair.slice(index + 1).trim()));
  }
  return [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');
}

async function getMe(baseUrl: string, cookie: string): Promise<Response> {
  return fetch(`${baseUrl}v1/users/me`, { headers: { cookie, accept: 'application/json' } });
}

/**
 * Resolves the signed-in user for SSR and client navigations. Runs on the web server, forwarding the
 * browser's cookies to the API (spec section 21). If the access token expired, it refreshes the session
 * and forwards the rotated cookies to the browser. Contains no auth logic — the API decides.
 */
export const fetchSession = createServerFn({ method: 'GET' }).handler(
  async (): Promise<UserProfile | null> => {
    const cookie = getRequestHeader('cookie') ?? '';
    const cookies = parseCookies(cookie);
    if (!cookies.has(AUTH_COOKIES.accessToken) && !cookies.has(AUTH_COOKIES.refreshToken))
      return null;

    const baseUrl = resolveApiBaseUrl();
    let response = await getMe(baseUrl, cookie);

    if (response.status === 401) {
      const csrf = cookies.get(AUTH_COOKIES.csrfToken);
      if (!csrf || !cookies.has(AUTH_COOKIES.refreshToken)) return null;

      const refreshed = await fetch(`${baseUrl}v1/auth/refresh`, {
        method: 'POST',
        headers: { cookie, [CSRF_HEADER]: csrf, accept: 'application/json' },
      });
      const setCookies = refreshed.headers.getSetCookie();
      if (setCookies.length > 0) appendResponseHeader('set-cookie', setCookies);
      if (!refreshed.ok) return null;

      const rotated = applySetCookies(cookie, setCookies);
      refreshedRequestCookies.set(getRequest(), rotated);
      response = await getMe(baseUrl, rotated);
    }

    if (response.status === 401) return null;
    if (!response.ok) throw new Error(`Session lookup failed with status ${response.status}`);
    return UserProfileSchema.parse(await response.json());
  },
);
