import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../../config/app-config';
import type { LinkPreviewSource, PageMetadata } from '../../application/ports';
import { parseHtmlMetadata } from './html-metadata';
import { decodeText, safeFetch } from './safe-http';

interface OEmbedResponse {
  title?: unknown;
  provider_name?: unknown;
  author_name?: unknown;
  thumbnail_url?: unknown;
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Fetches pages and oEmbed documents through the SSRF-safe client. */
@Injectable()
export class HttpLinkPreviewSource implements LinkPreviewSource {
  constructor(private readonly config: AppConfig) {}

  async describe(url: string, oEmbedUrl: string | null): Promise<PageMetadata> {
    const allowPrivateNetworks = this.config.linkPreviewAllowPrivateNetworks;
    if (oEmbedUrl) {
      const response = await safeFetch(oEmbedUrl, {
        accept: ['application/json', 'text/json', 'text/javascript'],
        maxBytes: 256 * 1024,
        truncate: false,
        allowPrivateNetworks,
      });
      const data = JSON.parse(decodeText(response.body)) as OEmbedResponse;
      const thumbnail = text(data.thumbnail_url, 2048);
      return {
        url,
        title: text(data.title, 300),
        description: text(data.author_name, 1_000),
        siteName: text(data.provider_name, 120),
        imageUrl: /^https?:\/\//.test(thumbnail) ? thumbnail : null,
      };
    }
    const page = await safeFetch(url, {
      accept: ['text/html', 'application/xhtml+xml'],
      // Metadata lives in <head>; the rest of the document is never needed.
      maxBytes: 512 * 1024,
      truncate: true,
      allowPrivateNetworks,
    });
    const metadata = parseHtmlMetadata(decodeText(page.body), page.url);
    return { url: page.url, ...metadata };
  }

  async fetchImage(url: string, maxBytes: number): Promise<Buffer | null> {
    const image = await safeFetch(url, {
      accept: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
      maxBytes,
      truncate: false,
      allowPrivateNetworks: this.config.linkPreviewAllowPrivateNetworks,
    });
    return image.body;
  }
}
