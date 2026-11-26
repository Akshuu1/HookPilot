import { defineConfig, devices } from '@playwright/test';
import { getConfig } from './config.js';

const config = getConfig();

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  retries: 1,
  workers: 1,
  reporter: [
    ['html', { outputFolder: '../test-results/playwright-report', open: 'never' }],
    ['json', { outputFile: '../test-results/playwright-results.json' }],
    ['list'],
  ],
  use: {
    baseURL: config.WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'on',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile',
      use: {
        viewport: { width: 375, height: 667 },
      },
    },
  ],
});
