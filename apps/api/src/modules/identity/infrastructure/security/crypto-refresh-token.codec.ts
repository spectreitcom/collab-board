import { createHash, randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { SessionId } from '../../domain';
import type { RefreshTokenCodec } from '../../application/ports';

const SECRET = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Refresh tokens are `<sessionId>.<32 random bytes base64url>`; only the SHA-256 of the secret is stored. */
@Injectable()
export class CryptoRefreshTokenCodec implements RefreshTokenCodec {
  generate(sessionId: SessionId): { token: string; hash: string } {
    const secret = randomBytes(32).toString('base64url');
    return { token: `${sessionId}.${secret}`, hash: sha256(secret) };
  }

  parse(token: string): { sessionId: SessionId; hash: string } | null {
    const dot = token.indexOf('.');
    if (dot < 0) return null;
    const sessionId = SessionId.parse(token.slice(0, dot));
    const secret = token.slice(dot + 1);
    if (!sessionId || !SECRET.test(secret)) return null;
    return { sessionId, hash: sha256(secret) };
  }
}
