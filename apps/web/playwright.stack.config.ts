import { defineConfig, devices } from '@playwright/test';

/**
 * Full-stack E2E tests (web + API + PostgreSQL + Redis behind Nginx). Expects a running stack, e.g.
 *   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --wait
 *   pnpm --filter @board/web test:e2e:stack
 */
export default defineConfig({
  testDir: './e2e/stack',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
