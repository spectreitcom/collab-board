import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 configuration (ADR-005).
 * The datasource URL is optional so `prisma generate` works without a database (CI, Docker build stage);
 * migrate commands fail fast with a clear error when DATABASE_URL is missing.
 */
export default defineConfig({
  schema: 'prisma/schema',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
