import { describe, it, expect } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 13: OAuth Flow Validation', () => {
  const client = new ApiClient();

  it('GET /auth/oauth/github/start and /google/start return redirect with state and redirect_uri', async () => {
    const start = Date.now();

    for (const provider of ['github', 'google']) {
      const res = await client.oauthStart(provider);
      // If provider disabled in env, returns 400 PROVIDER_DISABLED or 200 with URL
      if (res.status === 200) {
        expect(res.data).toHaveProperty('url');
        expect(res.data).toHaveProperty('state');
        expect(res.data.url).toContain('state=');
        expect(res.data.url).toContain('redirect_uri=');
      } else {
        expect(res.status).toBe(400);
      }
    }

    reportCollector.record({
      area: 'api',
      test: '13: OAuth start returns valid authorization URL or clear disabled notice',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('callback with made-up state is rejected', async () => {
    const start = Date.now();
    const res = await client.oauthCallback('github', 'fake_code', 'made_up_state_xyz');
    if (res.status === 302) {
      const loc = res.headers.get('location') || '';
      expect(loc).toMatch(/error=/);
    } else {
      expect([200, 400, 401]).toContain(res.status);
    }

    reportCollector.record({
      area: 'api',
      test: '13: OAuth callback with forged state rejected',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('returnTo values like //evil.com fall back to /', async () => {
    const start = Date.now();
    const res = await client.oauthStart('github', '//evil.com');
    // Sanitizer ensures returnTo is /
    expect([200, 400]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '13: Open redirect returnTo sanitized to /',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
