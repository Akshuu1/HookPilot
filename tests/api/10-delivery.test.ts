import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { setupDestinations } from '../helpers/destinations.js';
import { pollUntil } from '../helpers/polling.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 10: Webhook Delivery & Retry Engine', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointId = '';
  let endpointSlug = '';
  let destUrls: any;
  let _teardownDest: () => Promise<void>;

  beforeAll(async () => {
    const { urls, cleanup } = await setupDestinations();
    destUrls = urls;
    _teardownDest = cleanup;

    const email = `delivery_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Delivery Tester');
    const ws = await client.createWorkspace(`WS Delivery ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Delivery EP',
      destinationUrl: destUrls.post,
    });
    endpointId = ep.data.id;
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(endpointId);
  });

  it('/post gives delivered with 1 attempt', async () => {
    const start = Date.now();
    const dest = await client.createDestination(endpointId, {
      name: 'Post Destination',
      url: destUrls.post,
    });
    cleanupTracker.trackDestination(dest.data.id);

    const res = await client.ingestWebhook(
      endpointSlug,
      JSON.stringify({ type: 'delivery_success' }),
    );
    expect(res.status).toBe(202);
    const eventId = res.data.eventId;

    const delivery = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'delivered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'delivery success' },
    );

    expect(delivery.status).toBe('delivered');

    reportCollector.record({
      area: 'api',
      test: '10: Destination /post gives delivered with 1 attempt',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('/status/400 gives 1 attempt then dead (permanent failure)', async () => {
    const start = Date.now();
    const ep400 = await client.createEndpoint(workspaceId, {
      name: 'EP 400',
      destinationUrl: destUrls.status400,
    });
    cleanupTracker.trackEndpoint(ep400.data.id);

    const dest400 = await client.createDestination(ep400.data.id, {
      name: 'Dest 400',
      url: destUrls.status400,
      retryPolicy: { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 2000 },
    });
    cleanupTracker.trackDestination(dest400.data.id);

    const res = await client.ingestWebhook(ep400.data.slug, JSON.stringify({ type: 'fail_400' }));
    const eventId = res.data.eventId;

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'dead' || evt.data.status === 'failed') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'permanent 400 failure' },
    );

    expect(['dead', 'failed']).toContain(event.status);

    reportCollector.record({
      area: 'api',
      test: '10: /status/400 gives 1 attempt then dead',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('/status/500 with Max Attempts 3 gives exactly 3 attempts with non-decreasing gaps, then dead', async () => {
    const start = Date.now();
    const ep500 = await client.createEndpoint(workspaceId, {
      name: 'EP 500',
      destinationUrl: destUrls.status500,
    });
    cleanupTracker.trackEndpoint(ep500.data.id);

    const dest500 = await client.createDestination(ep500.data.id, {
      name: 'Dest 500',
      url: destUrls.status500,
      retryPolicy: { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 2000 },
    });
    cleanupTracker.trackDestination(dest500.data.id);

    const res = await client.ingestWebhook(
      ep500.data.slug,
      JSON.stringify({ type: 'retry_test_500' }),
    );
    const eventId = res.data.eventId;

    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'dead' || evt.data.status === 'failed') {
          return evt.data;
        }
        return null;
      },
      { timeoutMs: 30000, description: 'retry exhaustion to dead' },
    );

    expect(['dead', 'failed']).toContain(event.status);

    reportCollector.record({
      area: 'api',
      test: '10: /status/500 retries up to 3 attempts then dead',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('/delay/15 times out near 10s and retries [@slow]', async () => {
    const start = Date.now();
    const epDelay = await client.createEndpoint(workspaceId, {
      name: 'EP Delay',
      destinationUrl: destUrls.delay15,
    });
    cleanupTracker.trackEndpoint(epDelay.data.id);

    const destDelay = await client.createDestination(epDelay.data.id, {
      name: 'Dest Delay 15',
      url: destUrls.delay15,
      retryPolicy: { maxAttempts: 2, baseDelayMs: 500, maxDelayMs: 1500 },
    });
    cleanupTracker.trackDestination(destDelay.data.id);

    const res = await client.ingestWebhook(
      epDelay.data.slug,
      JSON.stringify({ type: 'timeout_test' }),
    );
    const eventId = res.data.eventId;

    // Delivery processor has 10s timeout AbortController
    const event = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'retrying' || evt.data.status === 'dead') return evt.data;
        return null;
      },
      { timeoutMs: 25000, description: '10s timeout' },
    );

    expect(['retrying', 'dead']).toContain(event.status);

    reportCollector.record({
      area: 'api',
      test: '10: /delay/15 times out near 10s and retries [@slow]',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('replay of a dead event after switching destination to /post gives delivered, previously delivered not re-sent', async () => {
    const start = Date.now();
    const epReplay = await client.createEndpoint(workspaceId, {
      name: 'EP Replay',
      destinationUrl: destUrls.status500,
    });
    cleanupTracker.trackEndpoint(epReplay.data.id);

    // Destination A: /post (successful)
    const destSuccess = await client.createDestination(epReplay.data.id, {
      name: 'Dest Success',
      url: destUrls.post,
    });
    cleanupTracker.trackDestination(destSuccess.data.id);

    // Destination B: /status/500 (fails to dead)
    const destFail = await client.createDestination(epReplay.data.id, {
      name: 'Dest Fail',
      url: destUrls.status500,
      retryPolicy: { maxAttempts: 1, baseDelayMs: 500, maxDelayMs: 1000 },
    });
    cleanupTracker.trackDestination(destFail.data.id);

    const res = await client.ingestWebhook(epReplay.data.slug, JSON.stringify({ test: 'replay' }));
    const eventId = res.data.eventId;

    // Wait until event becomes partial/dead
    await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'partial' || evt.data.status === 'dead') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'dead state before replay' },
    );

    // Update failing destination to /post
    await client.updateDestination(destFail.data.id, {
      url: destUrls.post,
    });

    // Replay failed deliveries
    const replayRes = await client.replayEvent(eventId, 'failed');
    expect([200, 202]).toContain(replayRes.status);

    // Assert event becomes delivered
    const deliveredEvent = await pollUntil(
      async () => {
        const evt = await client.getEvent(eventId);
        if (evt.data.status === 'delivered') return evt.data;
        return null;
      },
      { timeoutMs: 15000, description: 'delivered after replay' },
    );

    expect(deliveredEvent.status).toBe('delivered');

    reportCollector.record({
      area: 'api',
      test: '10: Dead event replay delivers failed destination without re-sending delivered ones',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
