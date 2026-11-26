import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 06: Webhook Ingest Engine', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointId = '';
  let endpointSlug = '';

  beforeAll(async () => {
    const email = `ingest_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Ingest Tester');
    const ws = await client.createWorkspace(`WS Ingest ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Ingest EP',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointId = ep.data.id;
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(endpointId);
  });

  it('valid POST returns 202 with eventId', async () => {
    const start = Date.now();
    const res = await client.ingestWebhook(endpointSlug, JSON.stringify({ hello: 'world' }));
    expect(res.status).toBe(202);
    expect(res.data).toHaveProperty('eventId');

    reportCollector.record({
      area: 'api',
      test: '06: Valid POST returns 202 with eventId',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('stores raw body byte-identical (odd whitespace, key order, unicode)', async () => {
    const start = Date.now();
    const exoticBody =
      '{\n  "z": 100, \n  "a": "unicode: 🚀 測試 日本語 🌾",\n  "spaced" :   true \n}';

    const res = await client.ingestWebhook(endpointSlug, exoticBody, {
      'Content-Type': 'application/json',
    });
    expect(res.status).toBe(202);

    const event = await client.getEvent(res.data.eventId);
    expect(event.data.rawBody).toBe(exoticBody);

    reportCollector.record({
      area: 'api',
      test: '06: Byte-identical raw body storage',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('invalid JSON body still returns 202 and stores raw string', async () => {
    const start = Date.now();
    const brokenBody = '{"truncated": true, "missingClosingBracket":';

    const res = await client.ingestWebhook(endpointSlug, brokenBody, {
      'Content-Type': 'application/json',
    });
    expect(res.status).toBe(202);

    const event = await client.getEvent(res.data.eventId);
    expect(event.data.rawBody).toBe(brokenBody);

    reportCollector.record({
      area: 'api',
      test: '06: Invalid JSON accepted and stored',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('2 MB body returns 413 Payload Too Large', async () => {
    const start = Date.now();
    const bigBody = 'x'.repeat(2 * 1024 * 1024);

    const res = await client.ingestWebhook(endpointSlug, bigBody);
    expect(res.status).toBe(413);

    reportCollector.record({
      area: 'api',
      test: '06: 2 MB body returns 413',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('unknown slug returns 404', async () => {
    const start = Date.now();
    const res = await client.ingestWebhook('totally-unknown-slug-xyz', 'hello');
    expect(res.status).toBe(404);

    reportCollector.record({
      area: 'api',
      test: '06: Unknown slug returns 404',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('inactive endpoint returns 404', async () => {
    const start = Date.now();
    await client.updateEndpoint(endpointId, { isActive: false });

    const res = await client.ingestWebhook(endpointSlug, 'test-inactive');
    expect(res.status).toBe(404);

    // Re-enable for subsequent tests
    await client.updateEndpoint(endpointId, { isActive: true });

    reportCollector.record({
      area: 'api',
      test: '06: Inactive endpoint returns 404',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
