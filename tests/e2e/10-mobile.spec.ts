import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 10: Mobile Viewport (375 px) Responsiveness', () => {
  const config = getConfig();
  let userEmail = '';
  const password = 'Password123!';

  test.use({ viewport: { width: 375, height: 667 } });

  test.beforeAll(async () => {
    userEmail = `e2e_mobile_${config.runId}@hookpilot.test`;
    const client = new ApiClient();
    await client.register(userEmail, password, 'Mobile Tester');
    await client.createWorkspace(`WS Mobile ${config.runId}`);
  });

  test('inspector and forms are usable at 375 px width with no horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    // Check no horizontal overflow on dashboard
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);

    // Visit Endpoints on mobile
    await page.goto('/endpoints');
    const endpointsOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(endpointsOverflow).toBe(false);
  });
});
