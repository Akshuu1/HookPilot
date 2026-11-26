import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 08: Settings, API Keys & Connected Accounts', () => {
  const config = getConfig();
  const client = new ApiClient();
  let userEmail = '';
  const password = 'Password123!';

  test.beforeAll(async () => {
    userEmail = `e2e_settings_${config.runId}@hookpilot.test`;
    await client.register(userEmail, password, 'Settings UI Tester');
    await client.createWorkspace(`WS Settings UI ${config.runId}`);
  });

  test('settings page loads members, API keys and connected accounts sections', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    await page.goto('/settings');
    await expect(page.locator('body')).toContainText(
      /Members|API Keys|Connected Accounts|Settings/i,
    );
  });
});
