import { AUTH_COOKIES } from '@board/contracts';

/** Reads one cookie from a `Cookie` header. */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/** Access token from the session cookie (browsers) or `auth.token` (tools and tests), like REST's Bearer header. */
export function handshakeToken(handshake: {
  headers: { cookie?: string };
  auth?: Record<string, unknown>;
}): string | null {
  const fromCookie = readCookie(handshake.headers.cookie, AUTH_COOKIES.accessToken);
  if (fromCookie) return fromCookie;
  const token = handshake.auth?.token;
  return typeof token === 'string' && token.length > 0 ? token : null;
}
