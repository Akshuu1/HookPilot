import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { isOriginAllowed } from '../config/cors.js';

const ORIGINAL_ENV = { ...process.env };

function setStrongProdEnv(overrides: Record<string, string> = {}) {
  process.env.NODE_ENV = 'production';
  process.env.MONGODB_URI = 'mongodb://localhost:27017/hookpilot_prod_test';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_ACCESS_SECRET = 'prod-access-secret-9b4f2e1a8c7d6e5f4a3b2c1d0e9f8a7b';
  process.env.JWT_REFRESH_SECRET = 'prod-refresh-secret-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';
  process.env.COOKIE_SECRET = 'prod-cookie-secret-7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f';
  process.env.ENCRYPTION_KEY = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  process.env.CORS_ORIGIN = 'https://hook-pilot-inky.vercel.app';
  for (const [k, v] of Object.entries(overrides)) {
    process.env[k] = v;
  }
}

describe('Strict CORS Policy & Cookie-Route Origin Enforcement', () => {
  beforeEach(() => {
    vi.resetModules();
    mongoose.deleteModel(/.+/);
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  describe('isOriginAllowed policy rules', () => {
    it('blocks unlisted *.vercel.app and *.onrender.com origins in all environments', () => {
      expect(
        isOriginAllowed('https://unlisted-app.vercel.app', {
          nodeEnv: 'development',
          corsOrigin: 'http://localhost:5173',
        }),
      ).toBe(false);

      expect(
        isOriginAllowed('https://unlisted-api.onrender.com', {
          nodeEnv: 'development',
          corsOrigin: 'http://localhost:5173',
        }),
      ).toBe(false);

      expect(
        isOriginAllowed('https://attacker-preview.vercel.app', {
          nodeEnv: 'production',
          corsOrigin: 'https://hook-pilot-inky.vercel.app',
        }),
      ).toBe(false);
    });

    it('allows localhost only outside production', () => {
      expect(
        isOriginAllowed('http://localhost:3000', {
          nodeEnv: 'development',
          corsOrigin: 'http://localhost:5173',
        }),
      ).toBe(true);

      expect(
        isOriginAllowed('http://localhost:5173', {
          nodeEnv: 'production',
          corsOrigin: 'https://hook-pilot-inky.vercel.app',
        }),
      ).toBe(false);
    });

    it('rejects wildcard patterns in production CORS_ORIGIN and allows exact matches only', () => {
      expect(
        isOriginAllowed('https://anything.vercel.app', {
          nodeEnv: 'production',
          corsOrigin: 'https://*.vercel.app,*',
        }),
      ).toBe(false);

      expect(
        isOriginAllowed('https://hook-pilot-inky.vercel.app', {
          nodeEnv: 'production',
          corsOrigin: 'https://hook-pilot-inky.vercel.app',
        }),
      ).toBe(true);
    });
  });

  describe('Express HTTP CORS & /auth/refresh, /auth/logout Origin enforcement', () => {
    it('refuses an unlisted vercel.app origin with credentials in production', async () => {
      setStrongProdEnv();
      const { createApp } = await import('../app.js');
      const prodApp = createApp();

      const res = await request(prodApp)
        .options('/workspaces')
        .set('Origin', 'https://evil-fork.vercel.app')
        .set('Access-Control-Request-Method', 'GET');

      expect(res.status).toBe(403);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();

      const getRes = await request(prodApp)
        .get('/health')
        .set('Origin', 'https://evil-fork.vercel.app');

      expect(getRes.status).toBe(403);
      expect(getRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('accepts the exact production origin with credentials', async () => {
      setStrongProdEnv();
      const { createApp } = await import('../app.js');
      const prodApp = createApp();

      const res = await request(prodApp)
        .get('/health')
        .set('Origin', 'https://hook-pilot-inky.vercel.app');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://hook-pilot-inky.vercel.app');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('allows origin-less requests on non-cookie routes such as /health', async () => {
      setStrongProdEnv();
      const { createApp } = await import('../app.js');
      const prodApp = createApp();

      const res = await request(prodApp).get('/health');
      expect(res.status).toBe(200);
    });

    it('rejects a forged or missing Origin on /auth/refresh and /auth/logout', async () => {
      setStrongProdEnv();
      const { createApp } = await import('../app.js');
      const prodApp = createApp();

      // 1. Forged unlisted Origin on /auth/refresh
      const forgedRefresh = await request(prodApp)
        .post('/auth/refresh')
        .set('Origin', 'https://forged-site.vercel.app')
        .set('Cookie', ['refreshToken=fake-token']);
      expect(forgedRefresh.status).toBe(403);
      expect(forgedRefresh.headers['access-control-allow-origin']).toBeUndefined();

      // 2. Missing Origin on /auth/refresh
      const missingOriginRefresh = await request(prodApp)
        .post('/auth/refresh')
        .set('Cookie', ['refreshToken=fake-token']);
      expect(missingOriginRefresh.status).toBe(403);

      // 3. Forged Origin on /auth/logout
      const forgedLogout = await request(prodApp)
        .post('/auth/logout')
        .set('Origin', 'https://forged-site.onrender.com')
        .set('Cookie', ['refreshToken=fake-token']);
      expect(forgedLogout.status).toBe(403);

      // 4. Missing Origin on /auth/logout
      const missingOriginLogout = await request(prodApp)
        .post('/auth/logout')
        .set('Cookie', ['refreshToken=fake-token']);
      expect(missingOriginLogout.status).toBe(403);
    });
  });
});
