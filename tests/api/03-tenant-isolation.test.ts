import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 03: Multi-Tenant Workspace Isolation', () => {
  const config = getConfig();
  const clientA = new ApiClient();
  const clientB = new ApiClient();

  let workspaceAId = '';
  let workspaceBId = '';
  let endpointAId = '';
  let destinationAId = '';
  let ruleAId = '';

  beforeAll(async () => {
    const emailA = `userA_${config.runId}@hookpilot.test`;
    const emailB = `userB_${config.runId}@hookpilot.test`;

    await clientA.register(emailA, 'Password123!', 'User A');
    const wsA = await clientA.createWorkspace(`Workspace A ${config.runId}`);
    workspaceAId = wsA.data.id;
    cleanupTracker.trackWorkspace(workspaceAId);

    const epA = await clientA.createEndpoint(workspaceAId, {
      name: 'Endpoint A',
      destinationUrl: 'https://httpbin.org/post',
    });
    endpointAId = epA.data.id;
    cleanupTracker.trackEndpoint(endpointAId);

    const destA = await clientA.createDestination(endpointAId, {
      name: 'Dest A',
      url: 'https://httpbin.org/post',
    });
    destinationAId = destA.data.id;
    cleanupTracker.trackDestination(destinationAId);

    const chanA = await clientA.createAlertChannel(workspaceAId, {
      type: 'email',
      name: 'Channel A',
      config: { emails: [emailA] },
    });
    cleanupTracker.trackAlertChannel(chanA.data.id, workspaceAId);

    const ruleA = await clientA.createAlertRule(workspaceAId, {
      name: 'Rule A',
      enabled: true,
      scope: { type: 'workspace' },
      condition: { type: 'delivery_dead', count: 1, windowMinutes: 60 },
      channelIds: [chanA.data.id],
    });
    ruleAId = ruleA.data.id;
    cleanupTracker.trackAlertRule(ruleAId);

    // Setup User B
    await clientB.register(emailB, 'Password123!', 'User B');
    const wsB = await clientB.createWorkspace(`Workspace B ${config.runId}`);
    workspaceBId = wsB.data.id;
    cleanupTracker.trackWorkspace(workspaceBId);
  });

  it('user B gets 403 or 404 when accessing user A endpoint', async () => {
    const start = Date.now();
    const res = await clientB.getEndpoint(endpointAId);
    expect([403, 404]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '03: Tenant cross-access to endpoint returns 403/404',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('user B gets 403 or 404 when accessing user A destination', async () => {
    const start = Date.now();
    const res = await clientB.getDestination(destinationAId);
    expect([403, 404]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '03: Tenant cross-access to destination returns 403/404',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('user B gets 403 or 404 when accessing user A alert rule', async () => {
    const start = Date.now();
    const res = await clientB.getAlertRule(ruleAId);
    expect([403, 404]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '03: Tenant cross-access to alert rule returns 403/404',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('lists never leak resources from other workspaces', async () => {
    const start = Date.now();
    const listRes = await clientB.listEndpoints(workspaceBId);
    const leaked = listRes.some((ep: any) => ep.id === endpointAId);
    expect(leaked).toBe(false);

    reportCollector.record({
      area: 'api',
      test: '03: Workspace endpoint list isolation',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
