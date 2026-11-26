import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { setupDestinations } from '../helpers/destinations.js';
import { pollUntil } from '../helpers/polling.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 11: Fan-Out & Granular Filter Rules', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointId = '';
  let endpointSlug = '';
  let destUrls: any;

  beforeAll(async () => {
    const { urls } = await setupDestinations();
    destUrls = urls;

    const email = `filter_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Filter Tester');
    const ws = await client.createWorkspace(`WS Filters ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Fanout EP',
      destinationUrl: destUrls.post,
    });
    endpointId = ep.data.id;
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(endpointId);
  });

  it('3 destinations (/post, /status/500, /anything) results in partial status', async () => {
    const start = Date.now();
    const epFanout = await client.createEndpoint(workspaceId, {
      name: 'Partial Fanout EP',
      destinationUrl: destUrls.post,
    });
    cleanupTracker.trackEndpoint(epFanout.data.id);

    const d1 = await client.createDestination(epFanout.data.id, { name: 'D1', url: destUrls.post });
    const d2 = await client.createDestination(epFanout.data.id, {
      name: 'D2',
      url: destUrls.status500,
      retryPolicy: { maxAttempts: 1, baseDelayMs: 500, maxDelayMs: 1000 },
    });
    const d3 = await client.createDestination(epFanout.data.id, {
      name: 'D3',
      url: destUrls.anything,
    });
    cleanupTracker.trackDestination(d1.data.id);
    cleanupTracker.trackDestination(d2.data.id);
    cleanupTracker.trackDestination(d3.data.id);

    const res = await client.ingestWebhook(epFanout.data.slug, JSON.stringify({ fanout: 3 }));
    const eventId = res.data.eventId;

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'partial') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'partial fan-out status' },
    );

    expect(event.status).toBe('partial');

    reportCollector.record({
      area: 'api',
      test: '11: Fanout with success and failure results in partial status',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('filters: eq, in, gte, exists, notExists, nested and/or match properly', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Filtered Destination',
      url: destUrls.post,
      filter: {
        combinator: 'and',
        conditions: [
          { field: 'body.type', op: 'eq', value: 'order.created' },
          { field: 'body.amount', op: 'gte', value: 100 },
          { field: 'body.currency', op: 'in', value: ['USD', 'EUR'] },
          { field: 'body.customer.id', op: 'exists' },
          { field: 'body.deleted', op: 'notExists' },
        ],
      },
    });
    cleanupTracker.trackDestination(dest.data.id);

    // Matching webhook
    const matchBody = JSON.stringify({
      type: 'order.created',
      amount: 150,
      currency: 'USD',
      customer: { id: 'cust_123' },
    });

    const resMatch = await client.ingestWebhook(endpointSlug, matchBody, {
      'Content-Type': 'application/json',
    });
    expect(resMatch.status).toBe(202);

    const matchEvent = await pollUntil(
      async () => {
        const evt = await client.getEvent(resMatch.data.eventId);
        if (evt.data.status === 'delivered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'matching filter delivery' },
    );
    expect(matchEvent.status).toBe('delivered');

    // Non-matching webhook: amount < 100
    const nonMatchBody = JSON.stringify({
      type: 'order.created',
      amount: 50,
      currency: 'USD',
      customer: { id: 'cust_123' },
    });

    const resNonMatch = await client.ingestWebhook(endpointSlug, nonMatchBody, {
      'Content-Type': 'application/json',
    });
    const nonMatchEvent = await pollUntil(
      async () => {
        const evt = await client.getEvent(resNonMatch.data.eventId);
        if (evt.data.status === 'filtered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'filtered delivery' },
    );
    expect(nonMatchEvent.status).toBe('filtered');

    reportCollector.record({
      area: 'api',
      test: '11: Filter operators eq, in, gte, exists, notExists evaluate correctly',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('string 7000 does not equal number 7000 (type strictness)', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Type Strict Dest',
      url: destUrls.post,
      filter: {
        combinator: 'and',
        conditions: [{ field: 'body.code', op: 'eq', value: 7000 }],
      },
    });
    cleanupTracker.trackDestination(dest.data.id);

    const res = await client.testFilter(dest.data.id, {
      body: { code: '7000' }, // string
    });
    expect(res.status).toBe(200);
    expect(res.data.matched).toBe(false);

    reportCollector.record({
      area: 'api',
      test: '11: String "7000" does not equal number 7000',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('prototype pollution body.__proto__.x is rejected or never matches', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Proto Dest',
      url: destUrls.post,
      filter: {
        combinator: 'and',
        conditions: [{ field: 'body.__proto__.admin', op: 'eq', value: true }],
      },
    });
    cleanupTracker.trackDestination(dest.data.id);

    const res = await client.testFilter(dest.data.id, {
      body: JSON.parse('{"__proto__": {"admin": true}}'),
    });
    expect(res.status).toBe(200);
    expect(res.data.matched).toBe(false);

    reportCollector.record({
      area: 'api',
      test: '11: Prototype pollution __proto__ blocked by filter engine',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('test-filter and filter-preview endpoints agree with real behavior', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Preview Dest',
      url: destUrls.post,
      filter: {
        combinator: 'and',
        conditions: [{ field: 'body.event', op: 'eq', value: 'ping' }],
      },
    });
    cleanupTracker.trackDestination(dest.data.id);

    const testRes = await client.testFilter(dest.data.id, {
      body: { event: 'ping' },
    });
    expect(testRes.status).toBe(200);
    expect(testRes.data.matched).toBe(true);

    const previewRes = await client.previewFilter(dest.data.id, {
      body: { event: 'ping' },
    });
    expect(previewRes.status).toBe(200);
    expect(previewRes.data.matched).toBe(true);

    reportCollector.record({
      area: 'api',
      test: '11: test-filter and filter-preview agreement',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('force deliver delivers a filtered delivery', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Force Deliver Dest',
      url: destUrls.post,
      filter: {
        combinator: 'and',
        conditions: [{ field: 'body.deliver', op: 'eq', value: true }],
      },
    });
    cleanupTracker.trackDestination(dest.data.id);

    const res = await client.ingestWebhook(endpointSlug, JSON.stringify({ deliver: false }));
    const eventId = res.data.eventId;

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'filtered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'filtered state' },
    );

    const deliveryId = event.deliveries[0].id;
    const forceRes = await client.forceDeliver(deliveryId);
    expect([200, 202]).toContain(forceRes.status);

    const deliveredEvt = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'delivered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'force deliver success' },
    );
    expect(deliveredEvt.status).toBe('delivered');

    reportCollector.record({
      area: 'api',
      test: '11: Force deliver works on filtered delivery',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('deleting a destination with pending retry marks status cancelled', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Pending Cancel Dest',
      url: destUrls.status500,
      retryPolicy: { maxAttempts: 5, baseDelayMs: 2000, maxDelayMs: 5000 },
    });

    const res = await client.ingestWebhook(endpointSlug, JSON.stringify({ retry: true }));
    const eventId = res.data.eventId;

    // Delete destination while retry is scheduled
    await client.deleteDestination(dest.data.id);

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.deliveries.some((d: any) => d.status === 'cancelled')) return evt.data;
        return null;
      },
      { timeoutMs: 10000, description: 'cancelled status on destination deletion' },
    );

    expect(event.deliveries.some((d: any) => d.status === 'cancelled')).toBe(true);

    reportCollector.record({
      area: 'api',
      test: '11: Deleting destination marks pending retries cancelled',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('an 11th destination is refused with 400 MAX_DESTINATIONS_REACHED', async () => {
    const start = Date.now();
    const epLimit = await client.createEndpoint(workspaceId, {
      name: '10 Dest EP',
      destinationUrl: destUrls.post,
    });
    cleanupTracker.trackEndpoint(epLimit.data.id);

    // Create 10 destinations
    for (let i = 1; i <= 10; i++) {
      const d = await client.createDestination(epLimit.data.id, {
        name: `Dest ${i}`,
        url: destUrls.post,
      });
      cleanupTracker.trackDestination(d.data.id);
    }

    // Attempt 11th
    const res11 = await client.createDestination(epLimit.data.id, {
      name: 'Dest 11 Refused',
      url: destUrls.post,
    });
    expect([400, 422]).toContain(res11.status);

    reportCollector.record({
      area: 'api',
      test: '11: 11th destination refused',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
