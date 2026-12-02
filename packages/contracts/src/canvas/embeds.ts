import { z } from 'zod';

/*
 * Video embeds (allowlist). Elements store only the provider and the video id; the iframe URL is always derived
 * here, never taken from stored or user-provided data.
 */

export const VideoProviderSchema = z.enum(['youtube', 'vimeo', 'loom']);
export type VideoProvider = z.infer<typeof VideoProviderSchema>;

const VIDEO_ID: Record<VideoProvider, RegExp> = {
  youtube: /^[A-Za-z0-9_-]{11}$/,
  vimeo: /^\d{1,12}$/,
  loom: /^[0-9a-f]{32}$/,
};

export const VideoEmbedSchema = z
  .object({ provider: VideoProviderSchema, videoId: z.string() })
  .refine((v) => VIDEO_ID[v.provider].test(v.videoId), { message: 'Invalid video id' });
export type VideoEmbed = z.infer<typeof VideoEmbedSchema>;

export const VIDEO_PROVIDER_NAME: Record<VideoProvider, string> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  loom: 'Loom',
};

/** Origins allowed as iframe sources (also used for a CSP `frame-src`). */
export const VIDEO_EMBED_ORIGINS = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://www.loom.com',
] as const;

function stripWww(host: string): string {
  return host
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/^m\./, '');
}

/** Recognizes YouTube, Vimeo and Loom URLs. Returns null for anything else. */
export function parseVideoEmbed(raw: string): VideoEmbed | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = stripWww(url.hostname);
  const segments = url.pathname.split('/').filter(Boolean);
  let candidate: VideoEmbed | null = null;

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (segments[0] === 'watch')
      candidate = { provider: 'youtube', videoId: url.searchParams.get('v') ?? '' };
    else if (['embed', 'shorts', 'live', 'v'].includes(segments[0] ?? ''))
      candidate = { provider: 'youtube', videoId: segments[1] ?? '' };
  } else if (host === 'youtu.be') {
    candidate = { provider: 'youtube', videoId: segments[0] ?? '' };
  } else if (host === 'vimeo.com') {
    const id = segments.find((s) => /^\d+$/.test(s));
    if (id) candidate = { provider: 'vimeo', videoId: id };
  } else if (host === 'player.vimeo.com' && segments[0] === 'video') {
    candidate = { provider: 'vimeo', videoId: segments[1] ?? '' };
  } else if (host === 'loom.com' && (segments[0] === 'share' || segments[0] === 'embed')) {
    candidate = { provider: 'loom', videoId: segments[1] ?? '' };
  }

  return candidate && VIDEO_ID[candidate.provider].test(candidate.videoId) ? candidate : null;
}

/** Iframe source for a validated embed. */
export function videoEmbedUrl(embed: VideoEmbed): string {
  switch (embed.provider) {
    case 'youtube':
      return `https://www.youtube-nocookie.com/embed/${embed.videoId}?autoplay=1&rel=0`;
    case 'vimeo':
      return `https://player.vimeo.com/video/${embed.videoId}?autoplay=1`;
    case 'loom':
      return `https://www.loom.com/embed/${embed.videoId}?autoplay=1`;
  }
}

/** Canonical page URL of the video (used for previews). */
export function videoPageUrl(embed: VideoEmbed): string {
  switch (embed.provider) {
    case 'youtube':
      return `https://www.youtube.com/watch?v=${embed.videoId}`;
    case 'vimeo':
      return `https://vimeo.com/${embed.videoId}`;
    case 'loom':
      return `https://www.loom.com/share/${embed.videoId}`;
  }
}

/** http(s) URLs only, at most 2048 characters. */
export const WebUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }));

/** Accepts text pasted by a user: adds `https://` when the scheme is missing. Returns null when it is not a URL. */
export function normalizeUserUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = WebUrlSchema.safeParse(withScheme);
  if (!parsed.success) return null;
  const host = new URL(parsed.data).hostname;
  // Require a dot in the host, so single words are not treated as links.
  return host.includes('.') ? new URL(parsed.data).toString() : null;
}
