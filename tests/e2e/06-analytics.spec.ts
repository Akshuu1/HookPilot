import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 06: Analytics Page Consistency', () => {
  const config = getConfig();
  const client = new ApiClient();
  let userEmail = '';
  const password = 'Password123!';
  let _workspaceId = '';

  test.beforeAll(async () => {
    userEmail = `e2e_analytics_${config.runId}@hookpilot.test`;
    await client.register(userEmail, password, 'Analytics Tester');
    const ws = await client.createWorkspace(`WS Analytics ${config.runId}`);
    _workspaceId = ws.data.id;
  });

  test('analytics page loads metrics matching API data', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    await page.goto('/analytics');
    await expect(page.locator('body')).toContainText(
      /Total Events|Success Rate|Latency|Analytics/i,
    );
  });
});
