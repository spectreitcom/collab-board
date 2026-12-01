import { z } from 'zod';

import { parseDuration } from './duration';

const duration = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((value, ctx) => {
      const ms = parseDuration(value);
      if (ms === null) {
        ctx.addIssue({ code: 'custom', message: 'Expected a duration like 15m, 12h or 30d' });
        return z.NEVER;
      }
      return ms;
    });

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

/**
 * Environment variables read by the API. Validated once at startup; the process refuses to boot
 * on invalid configuration. Variables for later phases (S3) are added with the features that use them.
 */
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  WEB_URL: z.url().default('http://localhost'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL: duration('15m'),
  REFRESH_TOKEN_TTL: duration('30d'),
  /** Secure cookies require HTTPS; defaults to true in production. */
  COOKIE_SECURE: booleanString.optional(),
  /** Requests per minute and IP for all endpoints. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
  /** Requests per minute and IP for credential endpoints (login, register). */
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  /** Outbox polling interval; 0 disables the background processor. */
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
});

export type Env = z.infer<typeof EnvSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
