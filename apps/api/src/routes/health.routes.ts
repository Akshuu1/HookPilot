import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { healthController } from '../controllers/health.controller.js';
import { registry, updateGauges } from '../config/metrics.js';

export const healthRouter = Router();

healthRouter.get('/', healthController.getRoot);
healthRouter.get('/health', healthController.getHealth);
healthRouter.get('/ready', healthController.getReady);

healthRouter.get('/metrics', async (req, res) => {
  if (env.METRICS_TOKEN) {
    const expected = Buffer.from(`Bearer ${env.METRICS_TOKEN}`);
    const actual = Buffer.from(req.headers.authorization ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      res.status(401).end();
      return;
    }
  } else if (env.NODE_ENV === 'production') {
    res.status(404).end();
    return;
  }

  await updateGauges();
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
});
