/* global __ENV, __VU, __ITER */
import http from 'k6/http';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';

export const options = {
  scenarios: {
    ramp_webhook: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 50,
      stages: [
        { target: 10, duration: '10s' },
        { target: 20, duration: '20s' },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'], // Threshold: p95 under 500 ms
    http_req_failed: ['rate<0.01'], // Threshold: error rate under 1 percent
  },
};

const API_URL = __ENV.API_URL || 'http://localhost:4000';
const ENDPOINT_SLUG = __ENV.ENDPOINT_SLUG || 'default-load-test';
const SIGNING_SECRET = __ENV.SIGNING_SECRET || 'secret-load-test';

export default function () {
  const payload = JSON.stringify({
    event: 'load_smoke',
    timestamp: Date.now(),
    vu: __VU,
    iter: __ITER,
  });

  const hasher = crypto.createHMAC('sha256', SIGNING_SECRET);
  hasher.update(payload);
  const signature = hasher.digest('hex');

  const headers = {
    'Content-Type': 'application/json',
    'x-signature-256': signature,
  };

  const res = http.post(`${API_URL}/in/${ENDPOINT_SLUG}`, payload, { headers });

  check(res, {
    'status is 202': (r) => r.status === 202,
    'has eventId': (r) => r.json('eventId') !== undefined,
  });

  sleep(0.05);
}
