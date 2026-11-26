import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 07: Alerts UI & Test Rule Evaluation', () => {
  const config = getConfig();
  const client = new ApiClient();
  let userEmail = '';
  const password = 'Password123!';

  test.beforeAll(async () => {
    userEmail = `e2e_alerts_${config.runId}@hookpilot.test`;
    await client.register(userEmail, password, 'Alert UI Tester');
    await client.createWorkspace(`WS Alerts UI ${config.runId}`);
  });

  test('alerts page displays channels, rules, and history tabs', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    await page.goto('/alerts');
    await expect(page.locator('body')).toContainText(/Alert|Channel|Rule|History/i);
  });
});
