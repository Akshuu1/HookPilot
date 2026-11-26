import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { getConfig } from '../config.js';
import { cleanupTracker } from '../helpers/cleanup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 12: Alert Rules & Dry-Run Evaluation', () => {
  const config = getConfig();
  const client = new ApiClient();
  let workspaceId = '';
  let channelId = '';
  const memberEmail = `alert_${config.runId}@hookpilot.test`;

  beforeAll(async () => {
    await client.register(memberEmail, 'Password123!', 'Alert Tester');
    const ws = await client.createWorkspace(`WS Alert ${config.runId}`);
    workspaceId = ws.data.id;
    cleanupTracker.trackWorkspace(workspaceId);

    const chan = await client.createAlertChannel(workspaceId, {
      type: 'email',
      name: 'Ops Email',
      config: { emails: [memberEmail] },
    });
    channelId = chan.data.id;
    cleanupTracker.trackAlertChannel(channelId, workspaceId);
  });

  it('creates rules of every condition type and executes dry-run test-evaluate', async () => {
    const start = Date.now();

    // 1. delivery_dead
    const rule1 = await client.createAlertRule(workspaceId, {
      name: 'Dead Delivery Alert',
      enabled: true,
      scope: { type: 'workspace' },
      condition: { type: 'delivery_dead', count: 5, windowMinutes: 15 },
      channelIds: [channelId],
    });
    expect(rule1.status).toBe(201);
    cleanupTracker.trackAlertRule(rule1.data.id);

    // 2. failure_rate
    const rule2 = await client.createAlertRule(workspaceId, {
      name: 'Failure Rate Alert',
      enabled: true,
      scope: { type: 'workspace' },
      condition: { type: 'failure_rate', thresholdPct: 10, windowMinutes: 30, minDeliveries: 20 },
      channelIds: [channelId],
    });
    expect(rule2.status).toBe(201);
    cleanupTracker.trackAlertRule(rule2.data.id);

    // 3. no_events
    const rule3 = await client.createAlertRule(workspaceId, {
      name: 'Inactivity Alert',
      enabled: true,
      scope: { type: 'workspace' },
      condition: { type: 'no_events', silenceMinutes: 60 },
      channelIds: [channelId],
    });
    expect(rule3.status).toBe(201);
    cleanupTracker.trackAlertRule(rule3.data.id);

    // Dry run evaluation
    const evalRes = await client.testEvaluateAlertRule(workspaceId, {
      ruleId: rule1.data.id,
    });
    expect(evalRes.status).toBe(200);
    expect(evalRes.data).toHaveProperty('wouldFire');
    expect(evalRes.data).toHaveProperty('currentValue');

    reportCollector.record({
      area: 'api',
      test: '12: Create rules of every condition type & test-evaluate',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('email recipient outside the workspace is rejected', async () => {
    const start = Date.now();
    const res = await client.createAlertChannel(workspaceId, {
      type: 'email',
      name: 'External Email',
      config: { emails: ['unauthorized-stranger@external.com'] },
    });
    expect([400, 422]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '12: External email recipient rejected',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('Slack webhook URL on non-hooks.slack.com host is rejected', async () => {
    const start = Date.now();
    const res = await client.createAlertChannel(workspaceId, {
      type: 'slack',
      name: 'Evil Slack',
      config: { webhookUrl: 'https://evil-webhook.attacker.com/services/123' },
    });
    expect([400, 422]).toContain(res.status);

    reportCollector.record({
      area: 'api',
      test: '12: Invalid Slack host rejected',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
