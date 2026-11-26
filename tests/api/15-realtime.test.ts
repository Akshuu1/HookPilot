import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { pollUntil } from '../helpers/polling.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 15: Realtime WebSocket Isolation', () => {
  const config = getConfig();
  const clientA = new ApiClient();
  const clientB = new ApiClient();

  let socketA: Socket | null = null;
  let socketB: Socket | null = null;

  let workspaceAId = '';
  let workspaceBId = '';
  let endpointSlugA = '';

  beforeAll(async () => {
    const emailA = `ws_a_${config.runId}@hookpilot.test`;
    const emailB = `ws_b_${config.runId}@hookpilot.test`;

    const resA = await clientA.register(emailA, 'Password123!', 'User A');
    const wsA = await clientA.createWorkspace(`WS A ${config.runId}`);
    workspaceAId = wsA.data.id;
    cleanupTracker.trackWorkspace(workspaceAId);

    const epA = await clientA.createEndpoint(workspaceAId, {
      name: 'EP A Realtime',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointSlugA = epA.data.slug;
    cleanupTracker.trackEndpoint(epA.data.id);

    const resB = await clientB.register(emailB, 'Password123!', 'User B');
    const wsB = await clientB.createWorkspace(`WS B ${config.runId}`);
    workspaceBId = wsB.data.id;
    cleanupTracker.trackWorkspace(workspaceBId);

    // Connect socket A
    socketA = ioClient(config.API_URL, {
      auth: { token: resA.data.accessToken },
      query: { workspaceId: workspaceAId },
      transports: ['websocket'],
    });

    // Connect socket B
    socketB = ioClient(config.API_URL, {
      auth: { token: resB.data.accessToken },
      query: { workspaceId: workspaceBId },
      transports: ['websocket'],
    });

    await Promise.all([
      new Promise<void>((resolve) => socketA!.on('connect', () => resolve())),
      new Promise<void>((resolve) => socketB!.on('connect', () => resolve())),
    ]);
  });

  afterAll(() => {
    socketA?.disconnect();
    socketB?.disconnect();
  });

  it('assert event message arrives at socket A within 5s, client B never receives it', async () => {
    const start = Date.now();
    let receivedA: any = null;
    let receivedB: any = null;

    socketA!.on('event.created', (msg) => {
      receivedA = msg;
    });

    socketB!.on('event.created', (msg) => {
      receivedB = msg;
    });

    // Ingest webhook into endpoint in workspace A
    await clientA.ingestWebhook(endpointSlugA, JSON.stringify({ live: true }));

    const arrivedA = await pollUntil(
      async () => {
        if (receivedA) return receivedA;
        return null;
      },
      { timeoutMs: 5000, description: 'socket A event receipt' },
    );

    expect(arrivedA).toBeTruthy();

    // Verify socket B received zero messages for workspace A
    expect(receivedB).toBeNull();

    reportCollector.record({
      area: 'api',
      test: '15: Socket.IO realtime delivery & workspace isolation',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
