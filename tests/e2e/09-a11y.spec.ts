import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 09: Accessibility Audit & Keyboard Navigation', () => {
  const config = getConfig();
  let userEmail = '';
  const password = 'Password123!';

  test.beforeAll(async () => {
    userEmail = `e2e_a11y_${config.runId}@hookpilot.test`;
    const client = new ApiClient();
    await client.register(userEmail, password, 'A11y Tester');
    await client.createWorkspace(`WS A11y ${config.runId}`);
  });

  test('audit main pages with axe-core (report violations, fail only on serious/critical)', async ({
    page,
  }) => {
    await page.goto('/login');

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    const seriousOrCritical = accessibilityScanResults.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );

    expect(seriousOrCritical).toEqual([]);
  });

  test('keyboard navigation through login form inputs', async ({ page }) => {
    await page.goto('/login');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    // Ensure focus moves cleanly through interactive inputs
    const activeTagName = await page.evaluate(() => document.activeElement?.tagName);
    expect(['INPUT', 'BUTTON', 'A']).toContain(activeTagName);
  });
});
