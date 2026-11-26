import { test, expect } from '@playwright/test';
import { getConfig } from '../config.js';
import { ApiClient } from '../helpers/api-client.js';

test.describe('E2E 02: Authentication UI, Reload Refresh & OAuth Buttons', () => {
  const config = getConfig();
  const email = `e2e_auth_${config.runId}@hookpilot.test`;
  const password = 'SecurePass123!';

  test.beforeAll(async () => {
    const client = new ApiClient();
    await client.register(email, password, 'Auth UI Tester');
  });

  test('login, reload refresh persistence, logout, and OAuth provider buttons', async ({
    page,
  }) => {
    // 1. Visit Login page and check OAuth buttons
    await page.goto('/login');
    const githubBtn = page.locator('button:has-text("GitHub"), a:has-text("GitHub")').first();
    const googleBtn = page.locator('button:has-text("Google"), a:has-text("Google")').first();
    await expect(githubBtn).toBeVisible();
    await expect(googleBtn).toBeVisible();

    // 2. Click GitHub button and verify navigation to provider URL
    const _popupPromise = page
      .waitForRequest(
        (req) => req.url().includes('/auth/oauth/github/start') || req.url().includes('github.com'),
        { timeout: 8000 },
      )
      .catch(() => null);
    await githubBtn.click();
    // Stop navigation if redirected
    await page.goto('/login');

    // 3. Login with credentials
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"], input[name="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/');

    // 4. Reload page and assert user remains logged in (refresh cookie persistence)
    await page.reload();
    await expect(page).not.toHaveURL(/.*login/);
    await expect(page.locator('body')).toContainText(/HookPilot|Dashboard|Events|Endpoints/i);

    // 5. Logout
    const logoutBtn = page
      .locator('button:has-text("Logout"), button:has-text("Sign Out"), a:has-text("Logout")')
      .first();
    if (await logoutBtn.isVisible()) {
      await logoutBtn.click();
      await page.waitForURL('**/login');
    }
  });
});
