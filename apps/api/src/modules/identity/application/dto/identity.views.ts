import type { Session, User } from '../../domain';

export interface UserView {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface SessionView {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface AuthResult {
  user: UserView;
  sessionId: string;
  tokens: AuthTokens;
}

export function toUserView(user: User): UserView {
  return {
    id: user.id,
    email: user.email.value,
    displayName: user.displayName.value,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toSessionView(session: Session, currentSessionId: string | null): SessionView {
  const s = session.toSnapshot();
  return {
    id: s.id,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    createdAt: s.createdAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    current: s.id === currentSessionId,
  };
}
