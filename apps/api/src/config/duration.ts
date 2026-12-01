const UNITS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const PATTERN = /^(\d+)(s|m|h|d)$/;

/** Parses `30s`, `15m`, `12h`, `30d` into milliseconds; returns null for anything else. */
export function parseDuration(value: string): number | null {
  const match = PATTERN.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof UNITS;
  return amount > 0 ? amount * UNITS[unit] : null;
}
