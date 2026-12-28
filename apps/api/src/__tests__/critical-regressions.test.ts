import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { createServer, type Server, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

const { jobs, fakeRedis, fakeQueue } = vi.hoisted(() => {
  const jobs: Array<{ data: Record<string, unknown> }> = [];
  return {
    jobs,
    fakeRedis: {
      status: 'ready',
      get: vi.fn(async (_key: string): Promise<string | null> => null),
      set: vi.fn(async () => 'OK'),
      del: vi.fn(async () => 1),
      publish: vi.fn(async () => 1),
    },
    fakeQueue: {
      add: async (_name: string, data: Record<string, unknown>) => void jobs.push({ data }),
      addBulk: async (bulk: Array<{ data: Record<string, unknown> }>) => void jobs.push(...bulk),
      getJob: async () => null,
    },
  };
});

vi.mock('../config/redis.js', () => ({ getRedisClient: () => fakeRedis }));
vi.mock('../config/queue.js', () => ({ getDeliveryQueue: () => fakeQueue }));
vi.mock('../../../worker/src/config/redis.js', () => ({
  getRedisClient: () => fakeRedis,
  getDeliveryQueue: () => fakeQueue,
}));

import { IngestService } from '../services/ingest.service.js';
import { eventRepository } from '../repositories/event.repository.js';
import { eventService } from '../services/event.service.js';
import { EndpointModel } from '../models/Endpoint.js';
import { EventModel } from '../models/Event.js';
import { DeliveryModel } from '../models/Delivery.js';
import { DestinationModel } from '../models/Destination.js';
import { reconcilerService } from '../../../worker/src/services/reconciler.service.js';
import { performDestinationDelivery } from '../../../worker/src/services/delivery.service.js';
import * as delivery from '../../../worker/src/services/delivery.service.js';
import { DeliveryProcessor } from '../../../worker/src/processors/delivery.processor.js';
import { outbound } from '../../../worker/src/utils/outbound-request.js';
import { env } from '../config/env.js';
import { app } from '../app.js';
import { encryptSecret } from '../utils/crypto.js';

let mongo: MongoMemoryServer;
const workspaceId = new Types.ObjectId();
const userId = new Types.ObjectId().toString();
const servers: Server[] = [];

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([EventModel.init(), DeliveryModel.init()]);
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  jobs.length = 0;
  fakeRedis.get.mockImplementation(async () => null);
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ALLOW_LOCAL_DESTINATION;
  servers.splice(0).forEach((s) => s.close());
});

const createEndpoint = (mode = 'forward') =>
  EndpointModel.create({
    workspaceId,
    name: 'Regression',
    slug: 'regression-slug',
    destinationUrl: 'https://example.com/hook',
    mode,
    isActive: true,
    duplicateWindowSeconds: 0,
    signatureConfig: { provider: 'none' },
    retryPolicy: { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 5000 },
  });

const ingest = (rawBody: string, headers: Record<string, string> = {}) =>
  new IngestService().handleIngest({
    slug: 'regression-slug',
    method: 'POST',
    headers,
    rawBody,
    bodySize: Buffer.byteLength(rawBody),
    contentType: 'application/json',
    sourceIp: '203.0.113.9',
  });

const listen = async (handler: RequestListener) => {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};

const send = (url: string) =>
  performDestinationDelivery(
    { _id: new Types.ObjectId(), headers: {}, rawBody: '{}' } as never,
    { url } as never,
    { slug: 'regression-slug' } as never,
    1,
  );

describe('webhooks are never silently lost', () => {
  it('stores empty bodies and dotted or $-prefixed header names as new events', async () => {
    await createEndpoint();
    const results = [
      await ingest('{"n":1}'),
      await ingest(''),
      await ingest('{"n":2}', { 'x.trace.id': 'abc', $odd: '1' }),
    ];

    expect(results.map((r) => r.isDuplicate)).toEqual([false, false, false]);
    expect(await EventModel.countDocuments()).toBe(3);
    const stored = await EventModel.findById(results[2]!.eventId);
    expect(stored!.headers['x.trace.id']).toBe('abc');
  });

  it('fails the request when the event cannot be stored', async () => {
    await createEndpoint();
    await ingest('{"n":1}');
    vi.spyOn(eventRepository, 'create').mockRejectedValue(new Error('database down'));

    await expect(ingest('{"n":2}')).rejects.toThrow('database down');
  });
});

describe('delivery scope', () => {
  it('never reconciles capture-only deliveries', async () => {
    await createEndpoint('capture-only');
    await ingest('{"n":1}');
    await DeliveryModel.collection.updateMany({}, { $set: { createdAt: new Date(0) } });

    expect(await DeliveryModel.countDocuments({ status: 'pending' })).toBe(1);
    await reconcilerService.reconcile();
    expect(jobs).toHaveLength(0);
  });

  it('bulk replays only the dead destinations, not the legacy URL or filtered ones', async () => {
    const endpoint = await createEndpoint();
    const event = await EventModel.create({
      workspaceId,
      endpointId: endpoint._id,
      method: 'POST',
      rawBody: '{}',
      bodySize: 2,
      sourceIp: '203.0.113.9',
      status: 'partial',
    });
    const [dead] = await Promise.all(
      (['dead', 'filtered', 'delivered'] as const).map((status) =>
        DeliveryModel.create({
          workspaceId,
          eventId: event._id,
          destinationId: new Types.ObjectId(),
          status,
        }),
      ),
    );

    const result = await eventService.bulkReplay({ workspaceId: workspaceId.toString() }, userId);

    expect(result.replayedCount).toBe(1);
    expect(jobs.map((j) => j.data)).toEqual([{ deliveryId: dead!._id.toString() }]);
  });

  it('sends one delivery per event through a connected CLI tunnel', async () => {
    const endpoint = await createEndpoint();
    for (const name of ['first', 'second']) {
      await DestinationModel.create({
        workspaceId,
        endpointId: endpoint._id,
        name,
        url: 'https://example.com/hook',
        isActive: true,
      });
    }
    await ingest('{"n":1}');
    const ids = jobs.map((j) => String(j.data.deliveryId));
    fakeRedis.get.mockImplementation(async (key) =>
      key.startsWith('tunnel:endpoint:') ? 'socket-1' : null,
    );
    const response = {
      status: 200,
      durationMs: 1,
      responseBodySnippet: 'ok',
      requestHeaders: {},
      responseHeaders: {},
    };
    const tunnel = vi.spyOn(delivery, 'performTunnelDelivery').mockResolvedValue(response);
    const network = vi.spyOn(delivery, 'performDestinationDelivery').mockResolvedValue(response);
    const processor = new DeliveryProcessor({
      canExecute: async () => ({ allowed: true }),
      recordSuccess: async () => {},
      recordFailure: async () => ({ tripped: false }),
    } as never);

    for (const deliveryId of ids) {
      await processor.process({ id: deliveryId, data: { deliveryId } } as never);
    }

    expect(ids).toHaveLength(2);
    expect(tunnel).toHaveBeenCalledTimes(1);
    expect(network).toHaveBeenCalledTimes(1);
  });
});

describe('outbound SSRF protection', () => {
  it('does not follow redirects', async () => {
    process.env.ALLOW_LOCAL_DESTINATION = 'true';
    let reached = false;
    const target = await listen((_req, res) => {
      reached = true;
      res.end('internal');
    });
    const redirector = await listen((_req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${target}/` }).end();
    });

    const result = await send(`http://127.0.0.1:${redirector}/`);

    expect(result.status).toBe(302);
    expect(reached).toBe(false);
  });

  it('refuses private addresses at connect time', async () => {
    for (const url of ['http://127.0.0.1:9/', 'http://[::ffff:127.0.0.1]:9/']) {
      expect((await send(url)).error).toContain('SSRF guard');
    }
    await expect(
      outbound.post('http://localhost:9/', {
        headers: {},
        body: '',
        signal: AbortSignal.timeout(2000),
      }),
    ).rejects.toThrow('SSRF guard');
  });
});

describe('metrics access', () => {
  afterEach(() => {
    delete env.METRICS_TOKEN;
  });

  it('requires the bearer token when one is set', async () => {
    env.METRICS_TOKEN = 'scrape-token';
    vi.spyOn(EventModel, 'countDocuments').mockResolvedValue(0 as never);

    expect((await request(app).get('/metrics')).status).toBe(401);
    const ok = await request(app).get('/metrics').set('Authorization', 'Bearer scrape-token');
    expect(ok.status).toBe(200);
  });

  it('is disabled in production without a token', async () => {
    const previous = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      expect((await request(app).get('/metrics')).status).toBe(404);
    } finally {
      env.NODE_ENV = previous;
    }
  });
});

describe('hardening', () => {
  it('searches for the text typed, not a regular expression', async () => {
    const endpoint = await createEndpoint();
    await ingest('{"note":"price (usd)"}');
    const search = (q: string) =>
      eventRepository.findEndpointEvents({ endpointId: endpoint.id, q, limit: 10 } as never);

    await expect(search('price (')).resolves.toBeDefined();
    expect(JSON.stringify(await search('.*'))).not.toContain('price');
  });

  it('keeps the exact bytes of a binary payload', async () => {
    await createEndpoint();
    const bytes = Buffer.from([0xff, 0xfe, 0x00, 0x41]);
    const response = await request(app)
      .post('/in/regression-slug')
      .set('Content-Type', 'application/octet-stream')
      .send(bytes);

    const stored = await EventModel.findById(response.body.eventId);
    expect(Buffer.from(stored!.rawBodyBase64!, 'base64')).toEqual(bytes);
  });

  it('answers 413 to an oversized payload instead of dropping the connection', async () => {
    const response = await request(app)
      .post('/in/regression-slug')
      .set('Content-Type', 'text/plain')
      .send('x'.repeat(1024 * 1024 + 10));

    expect(response.status).toBe(413);
  });

  it('does not store custom header values with the attempt', async () => {
    const result = await performDestinationDelivery(
      { _id: new Types.ObjectId(), headers: {}, rawBody: '{}' } as never,
      {
        url: 'http://127.0.0.1:9/',
        customHeaders: [{ name: 'X-Api-Key', valueEncrypted: encryptSecret('top-secret') }],
      } as never,
      { slug: 'regression-slug' } as never,
      1,
    );

    expect(result.requestHeaders['x-api-key']).toBe('[REDACTED]');
  });

  it('does not send a delivery that another job already handled', async () => {
    const endpoint = await createEndpoint();
    await DestinationModel.create({
      workspaceId,
      endpointId: endpoint._id,
      name: 'only',
      url: 'https://example.com/hook',
      isActive: true,
    });
    await ingest('{"n":1}');
    const deliveryId = String(jobs[0]!.data.deliveryId);
    await DeliveryModel.updateOne({ _id: deliveryId }, { status: 'delivered' });
    const network = vi.spyOn(delivery, 'performDestinationDelivery');
    const processor = new DeliveryProcessor({
      canExecute: async () => ({ allowed: true }),
    } as never);

    const result = await processor.process({ id: deliveryId, data: { deliveryId } } as never);

    expect(result.status).toBe('skipped');
    expect(network).not.toHaveBeenCalled();
  });
});
