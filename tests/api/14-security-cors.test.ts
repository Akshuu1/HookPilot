import { describe, it, expect } from 'vitest';
import { ApiClient } from '../helpers/api-client.js';
import { reportCollector } from '../helpers/report-collector.js';

describe('API 14: Security Headers & Strict CORS', () => {
  const client = new ApiClient();

  it('helmet security headers present in responses', async () => {
    const start = Date.now();
    const res = await client.health();

    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-dns-prefetch-control')).toBe('off');

    reportCollector.record({
      area: 'api',
      test: '14: Helmet security headers present',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('request from unauthorized Origin is rejected by CORS policy', async () => {
    const start = Date.now();
    const res = await fetch(`${client.baseUrl}/health`, {
      method: 'GET',
      headers: {
        Origin: 'https://evil-unauthorized-website.com',
      },
    });

    // CORS middleware either drops origin or returns 403 AppError
    const allowOrigin = res.headers.get('access-control-allow-origin');
    expect(allowOrigin).not.toBe('https://evil-unauthorized-website.com');

    reportCollector.record({
      area: 'api',
      test: '14: Strict CORS rejects unauthorized origin',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });

  it('error responses never include stack traces', async () => {
    const start = Date.now();
    const res = await client.getEndpoint('non-existent-id-xyz');
    expect(res.rawText).not.toContain('    at ');
    expect(res.data).not.toHaveProperty('stack');

    reportCollector.record({
      area: 'api',
      test: '14: Error responses never leak stack traces',
      status: 'passed',
      durationMs: Date.now() - start,
    });
  });
});
