import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../shared/infrastructure/redis/redis.service';
import type { PresenceStore } from '../application';
import type { PresenceRecord } from '../domain';

const PREFIX = 'presence:board:';
const key = (boardId: string, connectionId: string) => `${PREFIX}${boardId}:${connectionId}`;

/** `presence:board:{boardId}:{connectionId}` → JSON, with expiry (spec 27). */
@Injectable()
export class RedisPresenceStore implements PresenceStore {
  constructor(private readonly redis: RedisService) {}

  async put(boardId: string, record: PresenceRecord, ttlSeconds: number): Promise<void> {
    await this.redis.client.set(
      key(boardId, record.connectionId),
      JSON.stringify(record),
      'EX',
      ttlSeconds,
    );
  }

  async touch(boardId: string, connectionId: string, ttlSeconds: number): Promise<boolean> {
    return (await this.redis.client.expire(key(boardId, connectionId), ttlSeconds)) === 1;
  }

  async remove(boardId: string, connectionId: string): Promise<void> {
    await this.redis.client.del(key(boardId, connectionId));
  }

  async list(boardId: string): Promise<PresenceRecord[]> {
    const keys = await this.scan(`${PREFIX}${boardId}:*`);
    if (keys.length === 0) return [];
    const values = await this.redis.client.mget(keys);
    return values
      .filter((value): value is string => value !== null)
      .map((value) => JSON.parse(value) as PresenceRecord)
      .sort((a, b) => a.connectionId.localeCompare(b.connectionId));
  }

  async clear(): Promise<void> {
    const keys = await this.scan(`${PREFIX}*`);
    if (keys.length > 0) await this.redis.client.del(keys);
  }

  private async scan(pattern: string): Promise<string[]> {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await this.redis.client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = next;
      keys.push(...batch);
    } while (cursor !== '0');
    return keys;
  }
}
