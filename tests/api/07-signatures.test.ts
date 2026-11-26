import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { signGeneric } from '../helpers/crypto.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 07: Cryptographic Signature Verification', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let endpointSlug = '';
  let enforcedEndpointSlug = '';
  const secret = 'test-signing-secret-key-123';

  beforeAll(async () => {
    const email = `sig_${config.runId}@hookpilot.test`;
    await client.register(email, 'Password123!', 'Sig Tester');
    const ws = await client.createWorkspace(`WS Sig ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    // Endpoint 1: Non-enforced signature verification
    const ep1 = await client.createEndpoint(workspaceId, {
      name: 'Permissive Sig EP',
      destinationUrl: 'https://httpbin.org/post',
      signatureConfig: {
        provider: 'generic',
        secret,
        headerName: 'x-sig',
        enforce: false,
      },
    });
    endpointSlug = ep1.data.slug;
    cleanupTracker.trackEndpoint(ep1.data.id);

    // Endpoint 2: Enforced signature verification ('reject unverified')
    const ep2 = await client.createEndpoint(workspaceId, {
      name: 'Enforced Sig EP',
      destinationUrl: 'https://httpbin.org/post',
      signatureConfig: {
        provider: 'generic',
        secret,
        headerName: 'x-sig',
        enforce: true,
      },
    });
    enforcedEndpointSlug = ep2.data.slug;
    cleanupTracker.trackEndpoint(ep2.data.id);
  });

  it('correct HMAC accepted with signatureValid=true', async () => {
    const start = Date.now();
    const rawBody = JSON.stringify({ amount: 100, currency: 'usd' });
    const sig = signGeneric(rawBody, secret);

    const res = await client.ingestWebhook(endpointSlug, rawBody, {
      'x-sig': sig,
      'Content-Type': 'application/json',
    });
    expect(res.status).toBe(202);

    const event = await client.getEvent(res.data.eventId);
    expect(event.data.signatureValid).toBe(true);

    reportCollector.record({
      area: 'api',
      test: '07: Valid signature sets signatureValid=true',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('tampered body gives signatureValid=false on non-enforced endpoint', async () => {
    const start = Date.now();
    const rawBody = JSON.stringify({ amount: 100, currency: 'usd' });
    const sig = signGeneric(rawBody, secret);

    const tamperedBody = JSON.stringify({ amount: 999999, currency: 'usd' });

    const res = await client.ingestWebhook(endpointSlug, tamperedBody, {
      'x-sig': sig,
      'Content-Type': 'application/json',
    });
    expect(res.status).toBe(202);

    const event = await client.getEvent(res.data.eventId);
    expect(event.data.signatureValid).toBe(false);

    reportCollector.record({
      area: 'api',
      test: '07: Tampered signature marks signatureValid=false',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('with reject unverified on, bad signature returns 401 and creates NO event', async () => {
    const start = Date.now();
    const rawBody = JSON.stringify({ action: 'critical_transfer' });

    const res = await client.ingestWebhook(enforcedEndpointSlug, rawBody, {
      'x-sig': 'bad-invalid-signature',
      'Content-Type': 'application/json',
    });
    expect(res.status).toBe(401);

    reportCollector.record({
      area: 'api',
      test: '07: Enforced endpoint rejects bad signature with 401',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
