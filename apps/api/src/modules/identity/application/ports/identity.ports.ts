import type { Password, PasswordHash, SessionId, UserId } from '../../domain';

export const PASSWORD_HASHER = Symbol('PasswordHasher');
export interface PasswordHasher {
  hash(password: Password): Promise<PasswordHash>;
  verify(hash: PasswordHash, plain: string): Promise<boolean>;
  /** Performs a comparable amount of work for unknown accounts, so login timing does not reveal them. */
  verifyAgainstDummy(plain: string): Promise<void>;
}

export interface AccessTokenClaims {
  userId: UserId;
  sessionId: SessionId;
}

export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

export const ACCESS_TOKEN_SERVICE = Symbol('AccessTokenService');
export interface AccessTokenService {
  issue(claims: AccessTokenClaims, now: Date): Promise<IssuedToken>;
  /** Returns null for invalid, expired or malformed tokens. */
  verify(token: string): Promise<AccessTokenClaims | null>;
}

export const REFRESH_TOKEN_CODEC = Symbol('RefreshTokenCodec');
export interface RefreshTokenCodec {
  /** Creates `<sessionId>.<secret>` and the hash to store. */
  generate(sessionId: SessionId): { token: string; hash: string };
  /** Splits and hashes a presented token; null when malformed. */
  parse(token: string): { sessionId: SessionId; hash: string } | null;
}

/** Short-lived deny-list so access tokens of revoked sessions stop working before they expire. */
export const SESSION_REVOCATION_LIST = Symbol('SessionRevocationList');
export interface SessionRevocationList {
  add(sessionId: SessionId): Promise<void>;
  has(sessionId: SessionId): Promise<boolean>;
}

export const AUTH_SETTINGS = Symbol('AuthSettings');
export interface AuthSettings {
  accessTokenTtlMs: number;
  refreshTokenTtlMs: number;
  /** Window in which the previous refresh token is treated as a concurrent request, not theft. */
  refreshGraceMs: number;
}
