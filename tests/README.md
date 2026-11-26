# HookPilot Automated Test Suite

A comprehensive, production-safe end-to-end and API testing suite for **HookPilot**.
Can run against a **LIVE deployment** (e.g. Render / Vercel) or a **local Docker Compose** cluster with identical commands.

---

## 🏗️ Architecture & Directories

- `tests/config.ts`: Environment configuration validated with Zod, safety guards, and unique `runId` isolation.
- `tests/helpers/`:
  - `api-client.ts`: Fetch wrapper with token auth, cookies, and typed endpoints.
  - `warmup.ts`: 90-second health check polling for cold starts (Render/Koyeb free tier).
  - `polling.ts`: Polling with timeout for async conditions (never fixed sleeps).
  - `crypto.ts`: HMAC-SHA256 signature generators for Stripe, GitHub, and Generic webhooks.
  - `destinations.ts`: Destination selector (public `httpbin.org` vs local mock receiver).
  - `mock-receiver.ts`: Lightweight in-memory HTTP receiver for local runs.
  - `cleanup.ts`: Resource deletion tracker for test hygiene.
  - `report-collector.ts`: Generates `TEST_REPORT.md` and `test-summary.json`.
- `tests/api/`: 15 Vitest suites covering Health, Auth, Tenant Isolation, SSRF, Ingest, Signatures, Idempotency, Rate Limiting, Retries, Filters, Alerts, OAuth, Security Headers, and Realtime WebSocket isolation.
- `tests/e2e/`: 10 Playwright tests for desktop Chromium and a 375 px mobile viewport.
- `tests/load/`: k6 smoke test (20 req/s ramp for 30s with p95 < 500 ms).
- `tests/tunnel/`: CLI tunnel verification against a local server.

---

## ⚙️ Configuration & Environment Variables

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `WEB_URL` | URL | `http://localhost:5173` | Web frontend base URL |
| `API_URL` | URL | `http://localhost:4000` | Backend API base URL |
| `TEST_USER_EMAIL` | Email | `test-runner@hookpilot.dev` | Dedicated test account email |
| `TEST_USER_PASSWORD` | String | `TestPass123!` | Dedicated test account password |
| `TARGET` | String | `local` | `local` \| `staging` \| `production` |
| `CLEANUP` | Boolean | `true` | Auto-delete test endpoints, events, and rules |
| `ALLOW_PROD` | Boolean | `false` | Safety guard: required to run against `production` |
| `ALLOW_PRIVATE_DESTINATIONS` | Boolean | `false` | Permit localhost targets in local test env |
| `USE_HTTPBIN` | Boolean | `true` | Use `https://httpbin.org` destinations |

> **Production Safety Guard**: If `TARGET=production` and `ALLOW_PROD=true` is omitted, destructive and load tests throw a safety error and terminate immediately.

---

## 🚀 Running the Tests

### 1. Run Against Local Docker Compose
```bash
# Start Docker cluster
docker compose up -d

# Run fast smoke test (< 2 minutes)
npm run test:smoke

# Run full API suite
npm run test:api

# Run full E2E suite
npm run test:e2e

# Run load test (k6)
npm run test:load

# Run full live suite (API + E2E)
npm run test:live
```

### 2. Run Against Live Staging / Production
```bash
export TARGET=staging
export WEB_URL=https://hookpilot-staging.vercel.app
export API_URL=https://hookpilot-staging.onrender.com
export TEST_USER_EMAIL=ci-test@hookpilot.dev
export TEST_USER_PASSWORD=YourSecurePassword123!

npm run test:live
```

---

## 📊 Reading Reports
- **Playwright HTML Report**: `test-results/playwright-report/index.html`
- **Markdown Audit Report**: `TEST_REPORT.md`
- **JSON Summary**: `test-summary.json`

---

## ➕ How to Add a Test
1. For API: Create `tests/api/<number>-<name>.test.ts`. Import `ApiClient` and use `cleanupTracker` to track any created resource.
2. For E2E: Create `tests/e2e/<number>-<name>.spec.ts`. Use page object models and assert visible text or role locators.
