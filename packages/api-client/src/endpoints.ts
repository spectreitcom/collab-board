import {
  type AuthResponse,
  AuthResponseSchema,
  type ChangePasswordRequest,
  type CsrfTokenResponse,
  CsrfTokenResponseSchema,
  type LoginRequest,
  type RegisterRequest,
  type SessionListResponse,
  SessionListResponseSchema,
  type UpdateProfileRequest,
  type UserProfile,
  UserProfileSchema,
} from '@board/contracts';

import type { HttpClient } from './http-client.js';

/** Paths are relative to the API base URL (`/api`). */
export const AUTH_PATHS = {
  csrf: 'v1/auth/csrf',
  register: 'v1/auth/register',
  login: 'v1/auth/login',
  refresh: 'v1/auth/refresh',
  logout: 'v1/auth/logout',
} as const;

export function createAuthApi(http: HttpClient) {
  return {
    csrf: (): Promise<CsrfTokenResponse> =>
      http.request('GET', AUTH_PATHS.csrf, { schema: CsrfTokenResponseSchema }),
    register: (body: RegisterRequest): Promise<AuthResponse> =>
      http.request('POST', AUTH_PATHS.register, { body, schema: AuthResponseSchema }),
    login: (body: LoginRequest): Promise<AuthResponse> =>
      http.request('POST', AUTH_PATHS.login, { body, schema: AuthResponseSchema }),
    logout: (): Promise<void> => http.request('POST', AUTH_PATHS.logout),
  };
}

export function createUsersApi(http: HttpClient) {
  return {
    me: (): Promise<UserProfile> =>
      http.request('GET', 'v1/users/me', { schema: UserProfileSchema }),
    updateProfile: (body: UpdateProfileRequest): Promise<UserProfile> =>
      http.request('PATCH', 'v1/users/me', { body, schema: UserProfileSchema }),
    changePassword: (body: ChangePasswordRequest): Promise<void> =>
      http.request('POST', 'v1/users/me/password', { body }),
    sessions: (): Promise<SessionListResponse> =>
      http.request('GET', 'v1/users/me/sessions', { schema: SessionListResponseSchema }),
    revokeSession: (sessionId: string): Promise<void> =>
      http.request('DELETE', `v1/users/me/sessions/${encodeURIComponent(sessionId)}`),
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
export type UsersApi = ReturnType<typeof createUsersApi>;
