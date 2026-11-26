import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { signGeneric } from '../helpers/crypto.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 04: Endpoint Settings & Secret Preservation', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointId = '';
  let endpointSlug = '';
  const initialSecret = 'my-super-secret-hmac-key-999';

  beforeAll(async () => {
    const email = `ep_settings_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Settings Tester');
    const ws = await client.createWorkspace(`WS Settings ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'HMAC Endpoint',
      destinationUrl: 'https://httpbin.org/post',
      rateLimitPerMin: 100,
      signatureConfig: {
        provider: 'generic',
        secret: initialSecret,
        headerName: 'x-signature-256',
        enforce: false,
      },
    });
    endpointId = ep.data.id;
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(endpointId);
  });

  it('editing rate limit without providing secret preserves stored secret (regression fix)', async () => {
    const start = Date.now();

    // Partial update omitting secret
    const updateRes = await client.updateEndpoint(endpointId, {
      rateLimitPerMin: 250,
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.data.rateLimitPerMin).toBe(250);

    // Verify secret was preserved by sending a signed webhook
    const rawBody = JSON.stringify({ test: 'secret-preserved' });
    const sig = signGeneric(rawBody, initialSecret);

    const ingestRes = await client.ingestWebhook(endpointSlug, rawBody, {
      'x-signature-256': sig,
      'Content-Type': 'application/json',
    });
    expect(ingestRes.status).toBe(202);

    const eventRes = await client.getEvent(ingestRes.data.eventId);
    expect(eventRes.data.signatureValid).toBe(true);

    reportCollector.record({
      area: 'api',
      test: '04: Secret preserved across endpoint update',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('changing provider and back retains existing secret', async () => {
    const start = Date.now();

    // Change provider to generic again without re-typing secret
    const res = await client.updateEndpoint(endpointId, {
      signatureConfig: {
        provider: 'generic',
        headerName: 'x-signature-256',
      },
    });
    expect(res.status).toBe(200);

    const rawBody = JSON.stringify({ provider: 'round-trip' });
    const sig = signGeneric(rawBody, initialSecret);

    const ingestRes = await client.ingestWebhook(endpointSlug, rawBody, {
      'x-signature-256': sig,
      'Content-Type': 'application/json',
    });
    expect(ingestRes.status).toBe(202);

    const eventRes = await client.getEvent(ingestRes.data.eventId);
    expect(eventRes.data.signatureValid).toBe(true);

    reportCollector.record({
      area: 'api',
      test: '04: Provider round-trip retains secret',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
