/*
 * Minimal Open Graph / meta tag extraction. Only reads <title> and <meta> attributes — no scripts are run and no
 * DOM is built. Inputs are untrusted; outputs are plain, length-limited strings.
 */

export interface HtmlMetadata {
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code =
        entity[1]?.toLowerCase() === 'x'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function clean(text: string | undefined, max: number): string {
  if (!text) return '';
  // Control characters (U+0000–U+001F, U+007F) become spaces.
  // eslint-disable-next-line no-control-regex
  const CONTROL = /[\u0000-\u001f\u007f]+/g;
  return decodeEntities(text).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of tag.matchAll(pattern)) {
    result[match[1]!.toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return result;
}

/** Resolves an image reference against the page URL; only http(s) results are kept. */
function resolveImage(value: string | undefined, pageUrl: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(decodeEntities(value.trim()), pageUrl);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseHtmlMetadata(html: string, pageUrl: string): HtmlMetadata {
  const meta = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = attributes(match[1]!);
    const key = (attrs.property ?? attrs.name)?.toLowerCase();
    if (key && attrs.content !== undefined && !meta.has(key)) meta.set(key, attrs.content);
  }
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  return {
    title: clean(meta.get('og:title') ?? meta.get('twitter:title') ?? title, 300),
    description: clean(
      meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description'),
      1_000,
    ),
    siteName: clean(meta.get('og:site_name') ?? meta.get('application-name'), 120),
    imageUrl: resolveImage(
      meta.get('og:image:secure_url') ?? meta.get('og:image') ?? meta.get('twitter:image'),
      pageUrl,
    ),
  };
}
