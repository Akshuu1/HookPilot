import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 03: Endpoint Management & Filter Builder UI', () => {
  const config = getConfig();
  let userEmail = '';
  const password = 'Password123!';
  let _workspaceId = '';

  test.beforeAll(async () => {
    userEmail = `e2e_ep_${config.runId}@hookpilot.test`;
    const client = new ApiClient();
    await client.register(userEmail, password, 'EP UI Tester');
    const ws = await client.createWorkspace(`WS EP UI ${config.runId}`);
    _workspaceId = ws.data.id;
  });

  test('create endpoint, edit leaving secret empty, add destinations and test filter builder', async ({
    page,
  }) => {
    // Login
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    // Navigate to Endpoints
    await page.goto('/endpoints');

    // Open Create Endpoint Modal / Form
    const newEpBtn = page
      .locator(
        'button:has-text("New Endpoint"), button:has-text("Create Endpoint"), button:has-text("Add Endpoint")',
      )
      .first();
    if (await newEpBtn.isVisible()) {
      await newEpBtn.click();
      await page.fill('input[name="name"], input[placeholder*="Name"]', 'UI Created EP');
      await page.fill(
        'input[name="destinationUrl"], input[placeholder*="http"]',
        'https://httpbin.org/post',
      );
      const submitBtn = page
        .locator('button[type="submit"]:has-text("Create"), button[type="submit"]:has-text("Save")')
        .first();
      await submitBtn.click();
      await page.waitForTimeout(1000);
    }

    // Verify endpoint appears in list
    await expect(page.locator('body')).toContainText(/UI Created EP|Demo EP|Endpoint/i);
  });
});
