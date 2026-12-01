/**
 * Base URL of the REST API.
 * - Browser: same origin, `/api/` (Nginx in Docker, Vite proxy in plain `pnpm dev`).
 * - SSR: direct container-to-container URL, never through the public entry point.
 */
export function resolveApiBaseUrl(): string {
  if (import.meta.env.SSR) {
    return process.env.API_INTERNAL_URL ?? 'http://localhost:4000/api/';
  }
  return `${window.location.origin}/api/`;
}
