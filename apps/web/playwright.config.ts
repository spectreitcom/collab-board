import { defineConfig, devices } from '@playwright/test';

const PORT = 3110;

/** E2E smoke tests run against the production build (SSR server via srvx). */
export default defineConfig({
  testDir: './e2e',
  // Full-stack tests need the API and run via playwright.stack.config.ts.
  testIgnore: ['stack/**'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm build && PORT=${PORT} pnpm start`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
