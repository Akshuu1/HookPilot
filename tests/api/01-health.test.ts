import { describe, it, expect, beforeAll } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { warmupServer } from '../helpers/warmup.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 01: Health & Readiness', () => {
  const client = new ApiClient();

  beforeAll(async () => {
    await warmupServer();
  });

  it('/health returns 200 and operational status', async () => {
    const start = Date.now();
    const res = await client.health();
    const duration = Date.now() - start;

    expect(res.status).toBe(200);
    expect(res.data).toHaveProperty('status', 'ok');
    expect(res.data).toHaveProperty('timestamp');
    expect(res.data).toHaveProperty('uptime');

    reportCollector.record({
      area: 'api',
      test: '01: Health check /health',
      status: 'passed',
      durationMs: duration,
      notes: `Status: ${res.status}, uptime: ${res.data.uptime}s`,
    });
  });

  it('/ready returns 200 and reports healthy MongoDB and Redis components', async () => {
    const start = Date.now();
    const res = await client.ready();
    const duration = Date.now() - start;

    expect(res.status).toBe(200);
    expect(res.data).toHaveProperty('status', 'ready');
    expect(res.data.components).toBeDefined();
    expect(res.data.components.mongodb).toBeDefined();
    expect(res.data.components.mongodb.status).toBe('up');
    expect(res.data.components.redis).toBeDefined();
    expect(res.data.components.redis.status).toBe('up');

    reportCollector.record({
      area: 'api',
      test: '01: Readiness /ready with Mongo and Redis',
      status: 'passed',
      durationMs: duration,
      notes: `Mongo: ${res.data.components.mongodb.status}, Redis: ${res.data.components.redis.status}`,
    });
  });
});
