import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../../shared/infrastructure/redis/redis.service';
import type { LinkPreviewCache, PageMetadata } from '../../application/ports';

const TTL_SECONDS = 24 * 60 * 60;

/** Page metadata cached for a day (ADR-012: Redis as cache). */
@Injectable()
export class RedisLinkPreviewCache implements LinkPreviewCache {
  constructor(private readonly redis: RedisService) {}

  private key(url: string): string {
    return `link-preview:v1:${createHash('sha256').update(url).digest('hex')}`;
  }

  async get(url: string): Promise<PageMetadata | null> {
    const raw = await this.redis.client.get(this.key(url));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PageMetadata;
    } catch {
      return null;
    }
  }

  async set(url: string, metadata: PageMetadata): Promise<void> {
    await this.redis.client.set(this.key(url), JSON.stringify(metadata), 'EX', TTL_SECONDS);
  }
}
