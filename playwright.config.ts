import { defineConfig } from '@playwright/test';
import path from 'node:path';

const root = import.meta.dirname;
const db = path.join(root, 'test-results', 'e2e-scratch.db');

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/pw',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://localhost:5195',
    channel: 'chrome',
    viewport: { width: 1394, height: 868 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      // Fresh scratch DB on every run; the background sync runner is on so Jira changes flow without a manual tick.
      command: `rm -f ${db} ${db}-wal ${db}-shm && npm start -w apps/server`,
      url: 'http://localhost:4090/healthz',
      env: { PORT: '4090', DATABASE_URL: `file:${db}`, JIRA_SYNC_AUTORUN: 'true', LOG_LEVEL: 'warn', INTEGRATION_PROVIDER: 'fake' },
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      command: 'npm run dev -w apps/web -- --port 5195 --strictPort',
      url: 'http://localhost:5195',
      env: { API_TARGET: 'http://localhost:4090' },
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
