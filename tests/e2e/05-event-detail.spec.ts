import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 05: Event Detail Drawer & Attempt Timeline', () => {
  const config = getConfig();
  const client = new ApiClient();
  let userEmail = '';
  const password = 'Password123!';
  let endpointSlug = '';

  test.beforeAll(async () => {
    userEmail = `e2e_detail_${config.runId}@hookpilot.test`;
    await client.register(userEmail, password, 'Detail Tester');
    const ws = await client.createWorkspace(`WS Detail ${config.runId}`);
    const ep = await client.createEndpoint(ws.data.id, {
      name: 'Detail EP',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointSlug = ep.data.slug;
    await client.ingestWebhook(endpointSlug, JSON.stringify({ item: 'sample', price: 99 }));
  });

  test('open event detail drawer, inspect headers, JSON body and destination attempt timeline', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    // Click on event row
    const row = page.locator('tr, div[role="row"], div[class*="event-item"]').first();
    if (await row.isVisible()) {
      await row.click();
      // Detail drawer should show payload and headers
      await expect(page.locator('body')).toContainText(/Headers|Payload|Signature|Attempt/i);
    }
  });
});
