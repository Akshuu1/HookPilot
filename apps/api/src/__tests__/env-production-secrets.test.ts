import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { KNOWN_EXAMPLE_SECRETS, validateProductionSecrets } from '../config/env.js';
import {
  KNOWN_WORKER_EXAMPLE_ENCRYPTION_KEYS,
  validateWorkerProductionSecrets,
} from '../../../../apps/worker/src/config/env.js';

const ORIGINAL_ENV = { ...process.env };

const STRONG_PROD_SECRETS = {
  MONGODB_URI: 'mongodb://localhost:27017/hookpilot_prod',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'prod-access-secret-9b4f2e1a8c7d6e5f4a3b2c1d0e9f8a7b',
  JWT_REFRESH_SECRET: 'prod-refresh-secret-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
  COOKIE_SECRET: 'prod-cookie-secret-7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f',
  ENCRYPTION_KEY: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
};

describe('Production Secret Validation (API & Worker)', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('refuses every known .env.example secret value on API production startup without printing the value', async () => {
    for (const [key, examples] of Object.entries(KNOWN_EXAMPLE_SECRETS)) {
      const exampleValue = examples[0];
      vi.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        ...STRONG_PROD_SECRETS,
        NODE_ENV: 'production',
        [key]: exampleValue,
      };

      let caughtError: Error | null = null;
      try {
        await import('../config/env.js');
      } catch (err) {
        caughtError = err as Error;
      }

      expect(caughtError).not.toBeNull();
      expect(caughtError!.message).toContain(key);
      expect(caughtError!.message).not.toContain(exampleValue);
    }
  });

  it('refuses any API secret shorter than 32 characters in production without printing the value', async () => {
    const shortSecret = 'too-short-secret-value-25';
    expect(shortSecret.length).toBeLessThan(32);

    for (const key of [
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'COOKIE_SECRET',
      'ENCRYPTION_KEY',
    ] as const) {
      vi.resetModules();
      process.env = {
        ...ORIGINAL_ENV,
        ...STRONG_PROD_SECRETS,
        NODE_ENV: 'production',
        [key]: shortSecret,
      };

      let caughtError: Error | null = null;
      try {
        await import('../config/env.js');
      } catch (err) {
        caughtError = err as Error;
      }

      expect(caughtError).not.toBeNull();
      expect(caughtError!.message).toContain(key);
      expect(caughtError!.message).toContain('32');
      expect(caughtError!.message).not.toContain(shortSecret);
    }
  });

  it('refuses missing JWT_REFRESH_SECRET or COOKIE_SECRET in production instead of falling back to .env.example defaults', () => {
    const issues = validateProductionSecrets({
      JWT_ACCESS_SECRET: STRONG_PROD_SECRETS.JWT_ACCESS_SECRET,
      ENCRYPTION_KEY: STRONG_PROD_SECRETS.ENCRYPTION_KEY,
    });

    expect(issues.some((i) => i.includes('JWT_REFRESH_SECRET'))).toBe(true);
    expect(issues.some((i) => i.includes('COOKIE_SECRET'))).toBe(true);
  });

  it('allows API production startup when all secrets are unique and >= 32 characters', async () => {
    vi.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      ...STRONG_PROD_SECRETS,
      NODE_ENV: 'production',
    };

    const mod = await import('../config/env.js');
    expect(mod.env.NODE_ENV).toBe('production');
    expect(mod.validateProductionSecrets(process.env)).toHaveLength(0);
  });

  it('refuses known example ENCRYPTION_KEY and < 32-char ENCRYPTION_KEY in worker production startup without printing the value', async () => {
    const exampleKey = KNOWN_WORKER_EXAMPLE_ENCRYPTION_KEYS[0];
    expect(validateWorkerProductionSecrets({ ENCRYPTION_KEY: exampleKey })[0]).toContain(
      'ENCRYPTION_KEY',
    );

    vi.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: 'production',
      MONGODB_URI: STRONG_PROD_SECRETS.MONGODB_URI,
      REDIS_URL: STRONG_PROD_SECRETS.REDIS_URL,
      ENCRYPTION_KEY: exampleKey,
    };

    let workerErr: Error | null = null;
    try {
      await import('../../../../apps/worker/src/config/env.js');
    } catch (err) {
      workerErr = err as Error;
    }

    expect(workerErr).not.toBeNull();
    expect(workerErr!.message).toContain('ENCRYPTION_KEY');
    expect(workerErr!.message).not.toContain(exampleKey);

    const shortKey = 'short-worker-key-123';
    vi.resetModules();
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: 'production',
      MONGODB_URI: STRONG_PROD_SECRETS.MONGODB_URI,
      REDIS_URL: STRONG_PROD_SECRETS.REDIS_URL,
      ENCRYPTION_KEY: shortKey,
    };

    let shortErr: Error | null = null;
    try {
      await import('../../../../apps/worker/src/config/env.js');
    } catch (err) {
      shortErr = err as Error;
    }

    expect(shortErr).not.toBeNull();
    expect(shortErr!.message).toContain('ENCRYPTION_KEY');
    expect(shortErr!.message).not.toContain(shortKey);
  });
});
