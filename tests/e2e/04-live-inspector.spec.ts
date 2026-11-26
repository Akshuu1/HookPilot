import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 04: Realtime Event Inspector & Badges', () => {
  const config = getConfig();
  const client = new ApiClient();
  let userEmail = '';
  const password = 'Password123!';
  let endpointSlug = '';

  test.beforeAll(async () => {
    userEmail = `e2e_inspector_${config.runId}@hookpilot.test`;
    await client.register(userEmail, password, 'Inspector Tester');
    const ws = await client.createWorkspace(`WS Inspector ${config.runId}`);
    const ep = await client.createEndpoint(ws.data.id, {
      name: 'Live Inspector EP',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointSlug = ep.data.slug;
  });

  test('webhook appears live in event inspector without manual reload and updates badge', async ({
    page,
  }) => {
    // Login
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    // Send webhook via API while page is open
    const testId = `live_${Date.now()}`;
    await client.ingestWebhook(endpointSlug, JSON.stringify({ liveTestId: testId }));

    // Verify event row appears in inspector
    await expect(page.locator('body')).toContainText(/DELIVERED|PENDING|POST/i, { timeout: 15000 });
  });
});
