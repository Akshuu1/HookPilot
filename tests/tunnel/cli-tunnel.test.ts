import http from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { pollUntil } from '../helpers/polling.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('CLI Tunnel Test (Local Target Only)', () => {
  const config = getConfig();
  const client = new ApiClient();

  let localServer: http.Server | null = null;
  let cliProcess: ChildProcess | null = null;
  const receivedRequests: any[] = [];
  const cliLogs: string[] = [];

  const localPort = 9876;
  let workspaceId = '';
  let endpointSlug = '';
  let apiKeyRaw = '';

  beforeAll(async () => {
    if (config.TARGET !== 'local') {
      console.log('Skipping CLI tunnel test for non-local target.');
      return;
    }

    // 1. Start local dummy receiver
    await new Promise<void>((resolve, reject) => {
      localServer = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          receivedRequests.push({
            url: req.url,
            body: Buffer.concat(chunks).toString('utf8'),
          });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ forwarded: true }));
        });
      });
      localServer.on('error', reject);
      localServer.listen(localPort, () => resolve());
    });

    // 2. Setup workspace, endpoint and API key
    const email = `tunnel_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Tunnel Tester');
    const ws = await client.createWorkspace(`WS Tunnel ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const ep = await client.createEndpoint(workspaceId, {
      name: 'Tunnel Endpoint',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointSlug = ep.data.slug;
    cleanupTracker.trackEndpoint(ep.data.id);

    const keyRes = await client.createApiKey(workspaceId, 'Tunnel Test Key', 'member');
    apiKeyRaw = keyRes.data.key;
    cleanupTracker.trackApiKey(keyRes.data.id, workspaceId);
  });

  afterAll(async () => {
    if (cliProcess) {
      cliProcess.kill('SIGTERM');
      cliProcess = null;
    }
    if (localServer) {
      await new Promise<void>((r) => localServer!.close(() => r()));
      localServer = null;
    }
  });

  it('runs CLI listen, forwards webhook to local port and logs receipt', async () => {
    if (config.TARGET !== 'local') return;

    const start = Date.now();
    const cliEntryPath = path.resolve(process.cwd(), 'packages/cli/dist/index.js');

    cliProcess = spawn(
      'node',
      [
        cliEntryPath,
        'listen',
        '--endpoint',
        endpointSlug,
        '--forward-to',
        `http://localhost:${localPort}`,
        '--api-key',
        apiKeyRaw,
        '--api-url',
        config.API_URL,
      ],
      {
        env: { ...process.env, DEBUG: 'hookpilot*' },
      },
    );

    cliProcess.stdout?.on('data', (chunk) => cliLogs.push(chunk.toString()));
    cliProcess.stderr?.on('data', (chunk) => cliLogs.push(chunk.toString()));

    // Wait for tunnel connection
    await new Promise((r) => setTimeout(r, 2000));

    // Send webhook
    const testPayload = JSON.stringify({ tunnelMessage: 'hello from test' });
    await client.ingestWebhook(endpointSlug, testPayload);

    // Wait for request to arrive at localServer
    const arrived = await pollUntil(
      async () => {
        if (receivedRequests.length > 0) return receivedRequests[0];
        return null;
      },
      { timeoutMs: 15000, description: 'tunnel forwarding to local server' },
    );

    expect(arrived).toBeTruthy();
    expect(arrived.body).toBe(testPayload);

    reportCollector.record({
      area: 'cli',
      test: 'CLI tunnel receives webhook and forwards to local port',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
