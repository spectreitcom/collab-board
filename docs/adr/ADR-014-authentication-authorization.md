# ADR-014 – Authentication and Authorization

- **Status:** Accepted — implemented in Phase 2; resource-level authorization (workspace roles, `BoardAccessPolicy`) added in Phase 3
- **Date:** 2026-12-01

## Context

Spec sections 7, 21 and 29 require Argon2id password hashing, short-lived access tokens, refresh token rotation, revocable
sessions, **HttpOnly authentication cookies** (secure in production), CSRF protection, strict CORS, WebSocket origin validation,
and authenticated SSR requests that **forward authentication cookies** to the backend. The backend remains the source of truth
for authentication and authorization.

Planning decision D3 (2026-12-01) proposed keeping the access token in frontend memory and only the refresh token in a cookie.
That does not satisfy SSR: the TanStack Start server cannot see a token held in browser memory when rendering authenticated pages.
This ADR revises D3.

## Decision

- **Passwords:** Argon2id (`argon2` package), parameters documented in the identity module; hashes never leave the domain/infrastructure.
- **Access token:** short-lived JWT (default 15 min, `ACCESS_TOKEN_TTL`) signed with `JWT_ACCESS_SECRET`, sent as an
  **HttpOnly, SameSite=Lax cookie** (`Secure` in production). The API also accepts `Authorization: Bearer` for
  non-browser clients and tests.
- **Refresh token:** `<sessionId>.<256-bit random secret>` in an HttpOnly, SameSite=Lax cookie with path `/` (the SSR server
  must receive it to refresh on the user's behalf). Only the SHA-256 of the secret is stored on the `Session` record.
  Each refresh rotates the token. Presenting the _previous_ token within 15 s is treated as a concurrent refresh
  (`REFRESH_TOKEN_ROTATED`, session kept); any other stale or unknown token revokes the session (reuse detection).
  Sessions are listable and revocable.
- **Immediate revocation:** revoked session ids are kept in a Redis deny-list for the access-token lifetime; the global guard
  rejects their access tokens at once.
- **CSRF:** SameSite=Lax cookies plus a double-submit token for state-changing requests (non-HttpOnly CSRF cookie echoed
  in an `X-CSRF-Token` header) and an `Origin` check against `WEB_URL`.
- **SSR:** a TanStack Start server function forwards the incoming request's cookies to the API over the internal network.
  If the access token has expired it calls the refresh endpoint and forwards the rotated `Set-Cookie` headers to the browser.
  No auth logic is duplicated in server functions; the API decides.
- **WebSockets:** authenticated from the handshake cookies; `Origin` validated; access re-checked for every persistent operation.
- **Authorization:** resource-level policies in the domain/application layer of each module (workspace roles, board roles,
  spec section 12 permission matrix). Client-supplied user ids, roles, ownership, versions and revisions are never trusted.
- Rate limiting (Redis-backed, per IP behind one trusted proxy): global default (`RATE_LIMIT_PER_MINUTE`, 300) and a strict
  limit for login and registration (`AUTH_RATE_LIMIT_PER_MINUTE`, 10).
- Login timing: unknown emails run a dummy Argon2 verification so response times do not reveal registered accounts.
- Forms use `method="post"` so a submit before hydration never puts credentials into the URL.

## Alternatives

- **Access token in memory + refresh cookie (D3)** — rejected: breaks authenticated SSR.
- **Server-side sessions only (opaque session cookie)** — simpler revocation, but every request needs a session lookup;
  keeping a short-lived JWT plus revocable refresh sessions matches the specification.
- **External identity provider** — Enterprise SSO is outside the MVP.

## Consequences

- Tokens are never readable by JavaScript, reducing XSS impact; CSRF protection becomes mandatory and must be tested.
- Revocation of access tokens is bounded by their short TTL; refresh revocation is immediate.
- Integration and E2E tests must cover login, refresh rotation, reuse detection, logout, CSRF rejection and SSR with cookies.
