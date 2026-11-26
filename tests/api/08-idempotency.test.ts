import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 08: Idempotency & Duplicate Suppression', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointSlug = '';

  beforeAll(async () => {
    const email = `idem_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Idem Tester');
    const ws = await client.createWorkspace(`WS Idem ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Idempotency EP',
      destinationUrl: 'https://httpbin.org/post',
      duplicateWindowSeconds: 2, // short 2-second window for rapid test execution
    });
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(ep.data.id);
  });

  it('same Idempotency-Key twice gives the same eventId and duplicateCount=1', async () => {
    const start = Date.now();
    const key = `key_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const payload = JSON.stringify({ transfer: 100 });

    const res1 = await client.ingestWebhook(endpointSlug, payload, {
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
    });
    expect(res1.status).toBe(202);
    const eventId1 = res1.data.eventId;

    const res2 = await client.ingestWebhook(endpointSlug, payload, {
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
    });
    expect(res2.status).toBe(202);
    expect(res2.data.eventId).toBe(eventId1);

    const event = await client.getEvent(eventId1);
    expect(event.data.duplicateCount).toBeGreaterThanOrEqual(1);

    reportCollector.record({
      area: 'api',
      test: '08: Idempotency-Key deduplication',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('same body inside duplicate window gives same eventId, new event after window expires', async () => {
    const start = Date.now();
    const uniqueVal = `window_${Date.now()}_${Math.random()}`;
    const payload = JSON.stringify({ item: uniqueVal });

    // First request
    const res1 = await client.ingestWebhook(endpointSlug, payload, {
      'Content-Type': 'application/json',
    });
    expect(res1.status).toBe(202);
    const firstEventId = res1.data.eventId;

    // Second request immediately inside window
    const res2 = await client.ingestWebhook(endpointSlug, payload, {
      'Content-Type': 'application/json',
    });
    expect(res2.status).toBe(202);
    expect(res2.data.eventId).toBe(firstEventId);

    // Wait for window to expire (> 2 seconds)
    await new Promise((r) => setTimeout(r, 2500));

    // Third request outside window -> must create NEW event
    const res3 = await client.ingestWebhook(endpointSlug, payload, {
      'Content-Type': 'application/json',
    });
    expect(res3.status).toBe(202);
    expect(res3.data.eventId).not.toBe(firstEventId);

    reportCollector.record({
      area: 'api',
      test: '08: Duplicate window suppresses duplicate and releases after expiry',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('concurrent identical requests create exactly one primary event', async () => {
    const start = Date.now();
    const batchKey = `concurrent_${Date.now()}`;
    const payload = JSON.stringify({ batch: batchKey });

    const requests = Array.from({ length: 4 }).map(() =>
      client.ingestWebhook(endpointSlug, payload, {
        'Content-Type': 'application/json',
      }),
    );

    const results = await Promise.all(requests);
    for (const r of results) {
      expect(r.status).toBe(202);
    }

    const eventIds = new Set(results.map((r) => r.data.eventId));
    expect(eventIds.size).toBe(1);

    reportCollector.record({
      area: 'api',
      test: '08: Concurrent identical requests deduplicated to 1 event',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
