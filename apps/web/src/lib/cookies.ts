/** Parses a `Cookie` header (or `document.cookie`) into a name → value map. */
export function parseCookies(header: string): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies.set(name, decodeURIComponent(value));
    } catch {
      cookies.set(name, value);
    }
  }
  return cookies;
}

/** Reads a non-HttpOnly cookie in the browser. Returns null during SSR. */
export function readBrowserCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  return parseCookies(document.cookie).get(name) ?? null;
}
