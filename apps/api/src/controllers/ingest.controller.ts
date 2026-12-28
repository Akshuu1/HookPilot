import { isUtf8 } from 'node:buffer';
import type { Request, Response, NextFunction } from 'express';
import { checkEndpointRateLimit } from '../middlewares/ingest-rate-limiter.js';
import {
  IngestService,
  ingestService as defaultIngestService,
} from '../services/ingest.service.js';
import { ingestRequestsTotal, ingestDurationSeconds } from '../config/metrics.js';
import { logger } from '../config/logger.js';

export class IngestController {
  constructor(private readonly service: IngestService = defaultIngestService) {}

  ingest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const startTime = process.hrtime();
    const slug = String(req.params.slug);

    // Never label metrics with the slug: it is the secret part of the ingest URL,
    // and unknown slugs would create unlimited series.
    let endpointLabel = 'unknown';

    try {
      const rawBody = req.rawBody || '';
      const rawBodyBuffer = req.rawBodyBuffer || Buffer.from(rawBody, 'utf8');

      // Pre-resolve endpoint to apply rate limiting
      const endpoint = await this.service.resolveEndpoint(slug);

      endpointLabel = String(endpoint.id);

      const isAllowed = await checkEndpointRateLimit(endpoint.id, endpoint.rateLimitPerMin, res);
      if (!isAllowed) {
        ingestRequestsTotal.inc({ endpoint: endpointLabel, status: '429' });
        return;
      }

      const sourceIp = req.ip || req.socket.remoteAddress || 'unknown';

      const contentType = (req.headers['content-type'] as string) || null;

      const result = await this.service.handleIngest({
        slug,
        method: req.method,
        headers: req.headers,
        rawBody,
        rawBodyBase64: isUtf8(rawBodyBuffer) ? undefined : rawBodyBuffer.toString('base64'),
        bodySize: rawBodyBuffer.length,
        contentType,
        sourceIp,
      });

      const [seconds, nanoseconds] = process.hrtime(startTime);
      const duration = seconds + nanoseconds / 1e9;
      ingestRequestsTotal.inc({ endpoint: endpointLabel, status: '202' });
      ingestDurationSeconds.observe({ endpoint: endpointLabel }, duration);

      logger.info(
        {
          requestId: req.id,
          eventId: result.eventId,
          slug,
          durationMs: Math.round(duration * 1000),
        },
        'Webhook ingested successfully',
      );

      // 202 Accepted response with eventId
      if (result.isDuplicate) {
        res.setHeader('X-HookPilot-Duplicate', 'true');
        res.status(202).json({
          eventId: result.eventId,
          duplicate: true,
        });
        return;
      }

      res.status(202).json({
        eventId: result.eventId,
      });
    } catch (err) {
      const [seconds, nanoseconds] = process.hrtime(startTime);
      const duration = seconds + nanoseconds / 1e9;
      const status = (err as { statusCode?: number })?.statusCode || 500;
      ingestRequestsTotal.inc({ endpoint: endpointLabel, status: status.toString() });
      ingestDurationSeconds.observe({ endpoint: endpointLabel }, duration);

      next(err);
    }
  };
}

export const ingestController = new IngestController();
