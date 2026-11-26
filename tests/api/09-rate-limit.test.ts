import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 09: Endpoint Rate Limiting', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let rateLimitedSlug = '';

  beforeAll(async () => {
    const email = `rl_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'RL Tester');
    const ws = await client.createWorkspace(`WS RL ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    // Create endpoint with very small limit: 3 requests per minute
    const ep = await client.createEndpoint(workspaceId, {
      name: 'Rate Limited EP',
      destinationUrl: 'https://httpbin.org/post',
      rateLimitPerMin: 3,
    });
    rateLimitedSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(ep.data.id);
  });

  it('exceeding limit returns 429 with Retry-After header', async () => {
    const start = Date.now();

    let got429 = false;
    let retryAfter: string | null = null;

    for (let i = 0; i < 8; i++) {
      const res = await client.ingestWebhook(rateLimitedSlug, JSON.stringify({ hit: i }), {
        'Content-Type': 'application/json',
      });
      if (res.status === 429) {
        got429 = true;
        retryAfter = res.headers.get('retry-after');
        break;
      }
    }

    // In production target (or docker compose where NODE_ENV=production), rate limiter is active
    expect(got429).toBe(true);
    expect(retryAfter).toBeTruthy();

    reportCollector.record({
      area: 'api',
      test: '09: Rate limit exceeded returns 429 with Retry-After',
      status: 'passed',
      durationMs: Date.now() - start,
      notes: `Retry-After: ${retryAfter}s`,
    });
  });
});
