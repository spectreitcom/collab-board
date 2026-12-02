import { validateEnv } from './env';

const valid = {
  DATABASE_URL: 'postgresql://board:board@postgres:5432/board',
  REDIS_URL: 'redis://redis:6379',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  S3_ACCESS_KEY: 'board-minio',
  S3_SECRET_KEY: 'board-minio-secret',
};

describe('validateEnv', () => {
  it('applies defaults for optional variables', () => {
    expect(validateEnv(valid)).toEqual({
      ...valid,
      NODE_ENV: 'development',
      API_PORT: 4000,
      LOG_LEVEL: 'info',
      WEB_URL: 'http://localhost',
      ACCESS_TOKEN_TTL: 15 * 60_000,
      REFRESH_TOKEN_TTL: 30 * 86_400_000,
      RATE_LIMIT_PER_MINUTE: 300,
      AUTH_RATE_LIMIT_PER_MINUTE: 10,
      OUTBOX_POLL_INTERVAL_MS: 1000,
      S3_INTERNAL_ENDPOINT: 'http://minio:9000',
      S3_PUBLIC_ENDPOINT: 'http://localhost/storage',
      S3_BUCKET: 'board-assets',
      S3_REGION: 'us-east-1',
      ASSET_WORKSPACE_QUOTA_MB: 1024,
      ASSET_CLEANUP_INTERVAL_MS: 600_000,
      LINK_PREVIEW_ALLOW_PRIVATE_NETWORKS: false,
    });
  });

  it('rejects invalid bucket names and requires storage credentials', () => {
    expect(() => validateEnv({ ...valid, S3_BUCKET: 'Bad_Bucket' })).toThrow(/S3_BUCKET/);
    const { S3_SECRET_KEY: _secret, ...withoutSecret } = valid;
    expect(() => validateEnv(withoutSecret)).toThrow(/S3_SECRET_KEY/);
  });

  it('parses token lifetimes and the cookie flag', () => {
    const env = validateEnv({
      ...valid,
      ACCESS_TOKEN_TTL: '5m',
      REFRESH_TOKEN_TTL: '7d',
      COOKIE_SECURE: 'true',
    });
    expect(env.ACCESS_TOKEN_TTL).toBe(300_000);
    expect(env.REFRESH_TOKEN_TTL).toBe(7 * 86_400_000);
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('rejects a short JWT secret and malformed durations', () => {
    expect(() => validateEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() => validateEnv({ ...valid, ACCESS_TOKEN_TTL: '15 minutes' })).toThrow(
      /ACCESS_TOKEN_TTL/,
    );
  });

  it('coerces the port from a string', () => {
    expect(validateEnv({ ...valid, API_PORT: '4100' }).API_PORT).toBe(4100);
  });

  it('rejects missing or malformed required variables with a readable message', () => {
    expect(() => validateEnv({ REDIS_URL: 'http://redis' })).toThrow(
      /DATABASE_URL[\s\S]*REDIS_URL/,
    );
  });
});
