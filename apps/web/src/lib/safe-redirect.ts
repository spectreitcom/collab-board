/**
 * Accepts only same-origin relative paths for post-login redirects (no open redirects:
 * rejects absolute URLs, protocol-relative `//host` and backslash tricks).
 */
export function safeRedirect(target: unknown, fallback = '/dashboard'): string {
  if (typeof target !== 'string' || !target.startsWith('/')) return fallback;
  const hasControlChars = [...target].some((char) => char.charCodeAt(0) < 0x20);
  if (target.startsWith('//') || target.includes('\\') || hasControlChars) return fallback;
  return target;
}
