import { defineConfig, devices } from '@playwright/test';

// The browser suite runs against the real app and a real database: the CI job starts Postgres,
// seeds it, then lets Playwright drive the pages a guest actually uses.
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['json', { outputFile: 'playwright-report.json' }]] : 'list',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:3116',
    trace: 'retain-on-failure',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        // Its own server on its own port: the browser suite must not share the rate limiter with
        // the API suite that ran before it, or a legitimate save is refused with a 429.
        command: 'node server.js',
        url: 'http://127.0.0.1:3116/api/health',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        env: { PORT: '3116', THROTTLE_LIMIT: '100000', READ_LIMIT: '100000', WRITE_LIMIT: '100000' },
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
