import { z } from 'zod';

import { IdSchema } from '../common/ids.js';

// ---------------------------------------------------------------------------------------------
// Field rules shared by the API (authoritative) and the frontend (early feedback).

export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const DISPLAY_NAME_MAX_LENGTH = 64;

export const EmailSchema = z.email().max(EMAIL_MAX_LENGTH);
export const PasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
export const DisplayNameSchema = z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH);

// ---------------------------------------------------------------------------------------------
// Transport details of the cookie-based session (ADR-014).

export const AUTH_COOKIES = {
  /** Short-lived JWT, HttpOnly, path `/` (forwarded by SSR). */
  accessToken: 'board_at',
  /** Rotating refresh token, HttpOnly, path `/` (SSR must be able to refresh). */
  refreshToken: 'board_rt',
  /** Double-submit CSRF token, readable by JavaScript. */
  csrfToken: 'board_csrf',
} as const;

export const CSRF_HEADER = 'x-csrf-token';

// ---------------------------------------------------------------------------------------------
// Requests

export const RegisterRequestSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  displayName: DisplayNameSchema,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: DisplayNameSchema,
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: PasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

// ---------------------------------------------------------------------------------------------
// Responses

export const UserProfileSchema = z.object({
  id: IdSchema,
  email: z.string(),
  displayName: z.string(),
  createdAt: z.iso.datetime(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const AuthResponseSchema = z.object({
  user: UserProfileSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const SessionSchema = z.object({
  id: IdSchema,
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** True for the session that made the request. */
  current: z.boolean(),
});
export type Session = z.infer<typeof SessionSchema>;

export const SessionListResponseSchema = z.object({
  items: z.array(SessionSchema),
});
export type SessionListResponse = z.infer<typeof SessionListResponseSchema>;

export const CsrfTokenResponseSchema = z.object({
  csrfToken: z.string().min(1),
});
export type CsrfTokenResponse = z.infer<typeof CsrfTokenResponseSchema>;
