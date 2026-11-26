import { describe, it, expect } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 02: Authentication & Token Lifecycle', () => {
  const config = getConfig();
  const client = new ApiClient();
  const testEmail = `auth_${config.runId}_${Date.now()}@hookpilot.test`;
  const testPassword = 'SecureAuthPass123!';
  let initialRefreshTokenCookie = '';

  it('registers or logs in test user, returns accessToken and safe user object', async () => {
    const start = Date.now();
    let res = await client.register(testEmail, testPassword, 'Auth Tester');
    if (res.status === 409) {
      res = await client.login(testEmail, testPassword);
    }

    expect([200, 201]).toContain(res.status);
    expect(res.data).toHaveProperty('accessToken');
    expect(res.data).toHaveProperty('user');
    expect(res.data.user.email).toBe(testEmail);

    // Verify refresh cookie attributes
    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toBeTruthy();
    initialRefreshTokenCookie = setCookie!.split(';')[0];
    const cookieLower = setCookie!.toLowerCase();
    expect(cookieLower).toContain('httponly');
    expect(cookieLower).toContain('samesite');

    // Verify zero PII / secrets
    expect(res.data.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(res.data)).not.toContain('passwordHash');

    reportCollector.record({
      area: 'api',
      test: '02: Register/login with safe response & HttpOnly cookie',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('rejects wrong password with 401 INVALID_CREDENTIALS', async () => {
    const start = Date.now();
    const wrongClient = new ApiClient();
    const res = await wrongClient.login(testEmail, 'CompletelyWrongPass999!');

    expect(res.status).toBe(401);
    expect(res.data?.error?.code || res.data?.code).toBe('INVALID_CREDENTIALS');

    reportCollector.record({
      area: 'api',
      test: '02: Wrong password rejected with 401',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('/auth/me returns current user identity', async () => {
    const start = Date.now();
    const res = await client.getMe();
    expect(res.status).toBe(200);
    expect(res.data.user.email).toBe(testEmail);
    expect(res.data.user).not.toHaveProperty('passwordHash');

    reportCollector.record({
      area: 'api',
      test: '02: /auth/me returns current user profile',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('token refresh rotates cookie and invalidates old refresh token (reuse detection)', async () => {
    const start = Date.now();
    const refreshRes = await client.refresh();
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.data).toHaveProperty('accessToken');

    const newSetCookie = refreshRes.headers.get('set-cookie');
    expect(newSetCookie).toBeTruthy();
    const newCookie = newSetCookie!.split(';')[0];
    expect(newCookie).not.toBe(initialRefreshTokenCookie);

    // Old refresh token must now fail
    const oldReuseRes = await client.refresh(initialRefreshTokenCookie);
    expect(oldReuseRes.status).toBe(401);

    reportCollector.record({
      area: 'api',
      test: '02: Refresh rotates cookie and rejects old token',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('logout invalidates session and clears cookie', async () => {
    const start = Date.now();
    const logoutRes = await client.logout();
    expect(logoutRes.status).toBe(200);

    // Refresh after logout must fail
    const postLogoutRefresh = await client.refresh();
    expect(postLogoutRefresh.status).toBe(401);

    reportCollector.record({
      area: 'api',
      test: '02: Logout terminates session',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
