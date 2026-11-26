import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from './helpers/api-client.js';
import { getConfig } from './config.js';
import { warmupServer } from './helpers/warmup.js';
import { pollUntil } from './helpers/polling.js';
import { cleanupTracker } from './helpers/cleanup.js';

describe('Smoke Test Suite (< 2 minutes fast path)', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointId = '';
  let endpointSlug = '';
  let eventId = '';

  beforeAll(async () => {
    await warmupServer();
  });

  it('1. Health check /health returns 200', async () => {
    const res = await client.health();
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('ok');
  });

  it('2. Login / Register test user', async () => {
    const email = `smoke_${config.runId}@hookpilot.test`;
    const res = await client.register(email, 'Password123!', 'Smoke Runner');
    expect([200, 201]).toContain(res.status);
    expect(res.data).toHaveProperty('accessToken');

    const ws = await client.createWorkspace(`WS Smoke ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Smoke Endpoint',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointId = ep.data.id;
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(endpointId);
  });

  it('3. One ingest returns 202', async () => {
    const res = await client.ingestWebhook(endpointSlug, JSON.stringify({ smoke: true }));
    expect(res.status).toBe(202);
    expect(res.data).toHaveProperty('eventId');
    eventId = res.data.eventId;
  });

  it('4. One delivery reaches delivered status', async () => {
    const dest = await client.createDestination(endpointId, {
      name: 'Smoke Destination',
      url: 'https://httpbin.org/post',
    });
    cleanupTracker.trackDestination(dest.data.id);

    const res = await client.ingestWebhook(endpointSlug, JSON.stringify({ smokeDelivery: true }));
    const delEventId = res.data.eventId;

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(delEventId);
        if (evt.data.status === 'delivered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'smoke delivery' },
    );

    expect(event.status).toBe('delivered');
  });

  it('5. One replay succeeds', async () => {
    const replayRes = await client.replayEvent(eventId, 'all');
    expect([200, 202]).toContain(replayRes.status);
  });
});
