import type { z } from 'zod';

import { ApiError } from './api-error.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type QueryValue = string | number | boolean | null | undefined;

const UNSAFE_METHODS = new Set<HttpMethod>(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface CsrfOptions {
  /** Header the API expects the token in. */
  header: string;
  /** Returns the current token (e.g. from the CSRF cookie), fetching one if needed. */
  getToken(): string | null | Promise<string | null>;
}

export interface SessionRefreshOptions {
  /** Path of the refresh endpoint, relative to `baseUrl`. */
  path: string;
  /** Called when the session cannot be refreshed (the user must sign in again). */
  onExpired?(): void;
}

export interface HttpClientOptions {
  /** Absolute API base URL, e.g. `http://localhost/api`. */
  baseUrl: string;
  /** Injectable for SSR and tests. Defaults to the global `fetch` at call time. */
  fetch?: typeof fetch;
  /** Extra headers per request (e.g. forwarded cookies during SSR). */
  headers?: () => HeadersInit | undefined;
  /** Double-submit CSRF token for state-changing requests. */
  csrf?: CsrfOptions;
  /** Transparent session refresh on `401 UNAUTHENTICATED` (one retry per request). */
  refresh?: SessionRefreshOptions;
}

export interface RequestOptions<T> {
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** Runtime validation of the response body. */
  schema?: z.ZodType<T>;
  signal?: AbortSignal;
}

export interface HttpClient {
  request<T>(method: HttpMethod, path: string, options?: RequestOptions<T>): Promise<T>;
}

/** A missing access token (no domain `reason`) can be fixed by refreshing; wrong credentials cannot. */
function isRefreshable(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === 'UNAUTHENTICATED' && error.reason === undefined
  );
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  // Resolve the global fetch per call (not at creation), so later instrumentation or test stubs apply.
  const fetchFn: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  let refreshInFlight: Promise<boolean> | null = null;

  async function send<T>(method: HttpMethod, path: string, opts: RequestOptions<T>): Promise<T> {
    const { query, body, schema, signal } = opts;
    const url = new URL(`${baseUrl}/${path.replace(/^\/+/, '')}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }

    const headers = new Headers(options.headers?.());
    headers.set('Accept', 'application/json');
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.csrf && UNSAFE_METHODS.has(method)) {
      const token = await options.csrf.getToken();
      if (token) headers.set(options.csrf.header, token);
    }

    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        credentials: 'include',
        signal: signal ?? null,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ApiError(0, 'NETWORK_ERROR', 'Network request failed');
    }

    if (!response.ok) throw await ApiError.fromResponse(response);
    if (response.status === 204) return undefined as T;

    const data: unknown = await response.json().catch(() => {
      throw new ApiError(response.status, 'INVALID_RESPONSE', 'Response body is not valid JSON');
    });
    if (!schema) return data as T;

    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw new ApiError(response.status, 'INVALID_RESPONSE', 'Response does not match contract');
    }
    return parsed.data;
  }

  /** Single-flight: concurrent 401s share one refresh call. */
  function refreshSession(refresh: SessionRefreshOptions): Promise<boolean> {
    refreshInFlight ??= send('POST', refresh.path, {})
      .then(() => true)
      // Another tab/request rotated the cookie moments ago: the browser already holds the new one.
      .catch(
        (error: unknown) => error instanceof ApiError && error.reason === 'REFRESH_TOKEN_ROTATED',
      )
      .finally(() => {
        refreshInFlight = null;
      });
    return refreshInFlight;
  }

  async function request<T>(
    method: HttpMethod,
    path: string,
    opts: RequestOptions<T> = {},
  ): Promise<T> {
    const refresh = options.refresh;
    try {
      return await send(method, path, opts);
    } catch (error) {
      if (!refresh || path.replace(/^\/+/, '') === refresh.path || !isRefreshable(error))
        throw error;
      if (!(await refreshSession(refresh))) {
        refresh.onExpired?.();
        throw error;
      }
      return send(method, path, opts);
    }
  }

  return { request };
}
