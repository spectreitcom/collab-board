# REST API

> Living document. Interactive documentation: `/api/docs` (Swagger UI) and `/api/docs-json` (OpenAPI) in non-production environments.

## Conventions

- Base path `/api`; business endpoints are versioned: `/api/v1/...`. Health endpoints are version-neutral.
- JSON request and response bodies; unknown properties are rejected (`ValidationPipe` with `whitelist` + `forbidNonWhitelisted`).
- Every response carries `x-request-id` (reused from Nginx or generated) for log correlation.
- Cursor pagination: `?cursor=<opaque>&limit=<1..100>` → `{ items, nextCursor }` (`CursorPageQuerySchema` in `@board/contracts`).
- Board revisions are decimal strings (BigInt-safe).

## Errors

All errors use the `ErrorResponse` contract from `@board/contracts`:

```json
{
  "code": "VERSION_CONFLICT",
  "reason": "ELEMENT_VERSION_CONFLICT",
  "message": "Element was modified",
  "details": [{ "path": "name", "message": "name must be a string" }],
  "correlationId": "4f0c…"
}
```

| `code`              | HTTP      | Meaning                                          |
| ------------------- | --------- | ------------------------------------------------ |
| `VALIDATION_FAILED` | 400 / 422 | Invalid input or violated business rule          |
| `UNAUTHENTICATED`   | 401       | Missing or invalid credentials                   |
| `FORBIDDEN`         | 403       | Authenticated but not allowed                    |
| `NOT_FOUND`         | 404       | Resource does not exist (or is not visible)      |
| `CONFLICT`          | 409       | State conflict                                   |
| `VERSION_CONFLICT`  | 409       | Optimistic concurrency failure (spec section 20) |
| `PAYLOAD_TOO_LARGE` | 413       | Request too large                                |
| `RATE_LIMITED`      | 429       | Too many requests                                |
| `INTERNAL_ERROR`    | 500       | Unexpected error (details are never exposed)     |

`reason` is an optional, domain-specific code (e.g. `BOARD_NOT_FOUND`).

## Authentication

Browser clients use the HttpOnly session cookies set by `register`, `login` and `refresh` (ADR-014):

| Cookie       | Content                                                        | Flags                                                |
| ------------ | -------------------------------------------------------------- | ---------------------------------------------------- |
| `board_at`   | Access JWT (HS256, 15 min)                                     | HttpOnly, SameSite=Lax, Path=/, Secure in production |
| `board_rt`   | Refresh token `<sessionId>.<secret>` (30 days, rotated on use) | HttpOnly, SameSite=Lax, Path=/, Secure in production |
| `board_csrf` | CSRF token                                                     | readable by JavaScript, SameSite=Lax, Path=/         |

- Every route requires authentication unless marked public.
- State-changing requests with cookies must send `X-CSRF-Token: <board_csrf>`; a present `Origin` must equal `WEB_URL`.
- Tools and tests may use `Authorization: Bearer <access token>` without cookies (exempt from CSRF).
- Rate limits per client IP: 300 req/min overall, 10 req/min for login and registration (configurable). Exceeding returns `429 RATE_LIMITED`.

## Endpoints

| Method | Path                                   | Description                                                                                            | Auth                      | Status |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------- | ------ |
| GET    | `/api/health/live`                     | Liveness — process is running                                                                          | public                    | Done   |
| GET    | `/api/health/ready`                    | Readiness — PostgreSQL and Redis reachable; 503 otherwise                                              | public                    | Done   |
| GET    | `/api/v1/auth/csrf`                    | Issue (or return) the CSRF token cookie → `{ csrfToken }`                                              | public                    | Done   |
| POST   | `/api/v1/auth/register`                | Create an account and sign in → `201 { user }` + cookies; `409 EMAIL_ALREADY_TAKEN`                    | public, strict rate limit | Done   |
| POST   | `/api/v1/auth/login`                   | Sign in → `{ user }` + cookies; `401 INVALID_CREDENTIALS`                                              | public, strict rate limit | Done   |
| POST   | `/api/v1/auth/refresh`                 | Rotate the refresh token → `{ user }` + cookies; `401 INVALID_REFRESH_TOKEN` / `REFRESH_TOKEN_ROTATED` | refresh cookie            | Done   |
| POST   | `/api/v1/auth/logout`                  | Revoke the current session, clear cookies → `204` (idempotent)                                         | public                    | Done   |
| GET    | `/api/v1/users/me`                     | Current user profile                                                                                   | required                  | Done   |
| PATCH  | `/api/v1/users/me`                     | Update `displayName`                                                                                   | required                  | Done   |
| POST   | `/api/v1/users/me/password`            | Change password (`currentPassword`, `newPassword`); signs out other sessions → `204`                   | required                  | Done   |
| GET    | `/api/v1/users/me/sessions`            | Active sessions `{ items: Session[] }` with `current` flag                                             | required                  | Done   |
| DELETE | `/api/v1/users/me/sessions/:sessionId` | Revoke one of the user's sessions → `204`; `404` for foreign/unknown ids                               | required                  | Done   |

Remaining endpoints from spec section 20 (workspaces, boards, canvas, permissions, comments, assets, history, templates,
notifications, password reset) are added as their phases are implemented.
