/** Distinct, readable colours for collaborators' cursors and selections. */
const PALETTE = [
  '#e11d48',
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#ea580c',
  '#4f46e5',
] as const;

/** Stable colour per user (the same on every board and connection). */
export function presenceColor(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length]!;
}

/** Transient presence of one connection on one board (spec 11 "Presence"). Never persisted in PostgreSQL. */
export interface PresenceRecord {
  connectionId: string;
  userId: string;
  displayName: string;
  color: string;
  selection: string[];
  lastActiveAt: string;
}

/**
 * Token bucket: `capacity` messages at once, refilled at `perSecond`. Used to rate-limit WebSocket messages per
 * connection (spec 11, 29).
 */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    private readonly capacity: number,
    private readonly perSecond: number,
    now: number,
  ) {
    this.tokens = capacity;
    this.updatedAt = now;
  }

  take(now: number): boolean {
    this.tokens = Math.min(
      this.capacity,
      this.tokens + ((now - this.updatedAt) / 1000) * this.perSecond,
    );
    this.updatedAt = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
