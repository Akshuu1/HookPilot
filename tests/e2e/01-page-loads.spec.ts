import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 01: Full Page Health & Console Log Audit', () => {
  const config = getConfig();
  let userEmail = '';
  const password = 'Password123!';

  test.beforeAll(async () => {
    userEmail = `e2e_page_${config.runId}@hookpilot.test`;
    const client = new ApiClient();
    await client.register(userEmail, password, 'Page Tester');
    const ws = await client.createWorkspace(`WS Pages ${config.runId}`);
    await client.createEndpoint(ws.data.id, {
      name: 'Demo EP',
      destinationUrl: 'https://httpbin.org/post',
    });
  });

  test('loads every main page with zero console errors and saves screenshots', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    // Login
    await page.goto('/login');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');

    // Wait for redirect to dashboard
    await page.waitForURL('**/');
    await page.screenshot({ path: 'test-results/screenshots/01-dashboard.png', fullPage: true });

    // Visit Endpoints
    await page.goto('/endpoints');
    await expect(page.locator('body')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/02-endpoints.png', fullPage: true });

    // Visit Analytics
    await page.goto('/analytics');
    await expect(page.locator('body')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/03-analytics.png', fullPage: true });

    // Visit Alerts
    await page.goto('/alerts');
    await expect(page.locator('body')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/04-alerts.png', fullPage: true });

    // Visit Settings
    await page.goto('/settings');
    await expect(page.locator('body')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/05-settings.png', fullPage: true });

    // Assert zero critical console errors
    const seriousErrors = consoleErrors.filter(
      (err) => !err.includes('favicon') && !err.includes('404') && !err.includes('ResizeObserver'),
    );
    expect(seriousErrors).toHaveLength(0);
  });
});
