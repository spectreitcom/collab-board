import { defineConfig, devices } from '@playwright/test';

/**
 * Regenerates the README screenshots (`docs/images/*.png`) against a running stack, e.g.
 *   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --wait
 *   pnpm --filter @board/web screenshots
 * Use an empty database (or a separate Compose project): the script creates its own users and boards.
 */
export default defineConfig({
  testDir: './e2e/readme',
  workers: 1,
  timeout: 300_000,
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
});
