import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 05: SSRF Protection Guard', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';

  beforeAll(async () => {
    const email = `ssrf_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'SSRF Tester');
    const ws = await client.createWorkspace(`SSRF Workspace ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);
  });

  const forbiddenUrls = [
    'http://169.254.169.254',
    'http://localhost:3000',
    'http://127.0.0.1',
    'http://10.0.0.1',
    'http://192.168.1.1',
    'http://[::1]',
    'ftp://example.com',
  ];

  for (const targetUrl of forbiddenUrls) {
    it(`rejects destination ${targetUrl}`, async () => {
      const start = Date.now();
      const res = await client.createEndpoint(workspaceId, {
        name: `SSRF Test ${targetUrl}`,
        destinationUrl: targetUrl,
      });

      expect([400, 422]).toContain(res.status);

      reportCollector.record({
        area: 'api',
        test: `05: SSRF rejection for ${targetUrl}`,
        status: 'passed',
        durationMs: Date.now() - start,
        notes: `Rejected with status ${res.status}`,
      });
    });
  }
});
