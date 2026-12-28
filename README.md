# HookPilot

[![CI/CD Pipeline](https://github.com/Akshuu1/HookPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Akshuu1/HookPilot/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js Version](https://img.shields.io/badge/Node.js-22-green.svg)](https://nodejs.org/)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict%20ESM-3178C6.svg)](https://www.typescriptlang.org/)

HookPilot is a self-hostable webhook gateway and inspection dashboard. It captures raw incoming webhook requests (`POST /in/:slug`), verifies provider signatures (Stripe, GitHub, Shopify, or custom HMAC-SHA256), queues deliveries to one or more HTTP destinations (or streams them to `localhost` over the CLI tunnel) with exponential-backoff retries and a dead-letter queue, and pushes live status updates to a React dashboard. **Delivery is at-least-once** — HookPilot does not guarantee exactly-once delivery or strict ordering, so downstream receivers should be idempotent.

---

## 🖥️ Live Demo

| | |
| :--- | :--- |
| **Web app** | https://hook-pilot-inky.vercel.app |
| **API** | `https://hookpilot-api-bfj0.onrender.com` |
| **Demo login** | `demo@hookpilot.dev` / `Password123!` (read-only `viewer` role) |

The demo runs on free-tier hosting: the API sleeps when idle and takes about a minute to wake. If `/health` returns **503 "Service Suspended"**, the hosted API is offline; run the project locally with the Quickstart below.

The **Event Inspector** shows incoming webhooks live, with signature status, per-destination filter results, attempt timelines, payload inspection, duplicate counters and single or bulk replay.

![HookPilot demo: sign in, watch webhooks arrive live, inspect and replay one, see a failed delivery and analytics](docs/images/demo.gif)

[Watch the full demo video (MP4, 43 s)](docs/images/demo.mp4). Recorded against a local Docker Compose stack with sample data.

| Endpoints | Live Event Inspector |
| :---: | :---: |
| ![Endpoints page](docs/images/endpoints.png) | ![Event Inspector page](docs/images/event-inspector.png) |
| **Event detail and replay** | **Analytics** |
| ![Event detail drawer](docs/images/event-detail.png) | ![Analytics page](docs/images/analytics.png) |

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    Senders["External Webhook Senders\n(Stripe, GitHub, Shopify, Custom)"] -->|"POST /in/:slug"| StreamBuffer["Raw Body Capture\n(Stream Listener, 1 MB Cap)"]
    StreamBuffer --> RateLimiter["Atomic Redis Lua\nSliding Window Limiter"]
    RateLimiter --> HMAC["HMAC-SHA256 Signature Engine\n+ Deduplication"]
    HMAC -->|"1. Persist Event"| MongoEvents[("MongoDB 7\n(Events, Deliveries, Endpoints)")]
    HMAC -->|"2. Fan-Out & Enqueue"| BullMQ[("Redis 7 / BullMQ\n'delivery' Queue")]

    BullMQ -->|"Pop Job"| Worker["Delivery Worker\n- DNS Pinning SSRF Guard\n- Circuit Breaker (5xx)\n- Full-Jitter Backoff"]
    Worker -->|"Safe HTTP POST"| CustomerAPI["Destination URLs"]
    Worker -.->|"If Active CLI Session"| CLITunnel["Localhost CLI Tunnel\n(`hookpilot listen`)"]
    Worker -->|"Save Attempt"| MongoEvents
    Worker -->|"Publish Update"| RedisPubSub[("Redis Pub/Sub\n'events' channel")]

    RedisPubSub -->|"Socket.IO Redis Adapter"| SocketServer["Socket.IO Server"]
    SocketServer <-->|"WSS Room: ws:<workspaceId>"| Web["Web Dashboard\n(Live Event Inspector)"]
```

---

## 🚀 Key Features

* **Raw Byte Signature Verification**: Captures exact stream bytes ahead of JSON parsing for Stripe, GitHub, Shopify, and custom HMAC-SHA256 verification.
* **Multi-Destination Fan-Out & Filtering**: Route a single inbound webhook to multiple destinations with rule-based JSON/header filters (`eq`, `neq`, `in`, `contains`, `exists`, `notExists`, etc.).
* **At-Least-Once Retries & Dead Letter Quarantine**: Decoupled BullMQ workers with full-jitter exponential backoff move exhausted deliveries to a `dead` state without blocking active queues; single-event and bulk replays re-enqueue with deterministic job IDs.
* **Deduplication Window & Explicit Idempotency**: Supports `Idempotency-Key`, `X-GitHub-Delivery`, `Stripe-Signature` + `body.id`, and `Webhook-Id`, plus a configurable Redis duplicate window with duplicate counters on the original event.
* **Distributed Circuit Breaking**: Rolling-window failure tracking in Redis opens after consecutive downstream 5xx/timeout errors to avoid hammering degraded receivers.
* **Localhost Developer CLI Tunnel**: Bidirectional Socket.IO tunnel (`hookpilot listen 3000 --endpoint <slug>`) forwards webhooks to local development servers without opening firewall ports.
* **SSRF Defense & Strict Origin Checks**: Destination addresses are checked when resolved at connect time, blocking loopback, private, link-local, cloud metadata (`169.254.169.254`) and IPv4-mapped ranges; redirects are not followed; cookie auth routes strictly require allowlisted `Origin` headers.
* **Observability**: Prometheus metrics (`/metrics`, bearer-token protected in production), p50/p95/p99 latency tracking, and provisioned Grafana dashboards (`infra/grafana/`).

---

## 🛠️ Complete Tech Stack

| Layer | Technologies | Rationale |
| :--- | :--- | :--- |
| **Ingestion & API** | Node.js 22, TypeScript ESM, Express, Helmet, CORS | Asynchronous I/O with strict type safety and stream control |
| **Realtime Gateway** | Socket.IO, `@socket.io/redis-adapter` | Horizontally scalable WebSocket updates across instances |
| **Job Queue & Cache**| Redis 7.2, BullMQ, ioredis, Lua Scripting | Atomic sliding-window rate limits and persistent job queues |
| **Primary Database** | MongoDB 7.0, Mongoose | Polymorphic payload storage, compound indexes |
| **Web Dashboard** | React 18, Vite, TanStack Query, Tailwind CSS, Zustand, Recharts | Virtualized table with Socket.IO cache updates |
| **Developer CLI** | Node.js 22, Commander, Socket.IO Client, Chalk, Conf | Bidirectional streaming tunnel for localhost debugging |
| **Testing & Quality**| Vitest, Playwright, k6, ESLint, Prettier, Husky | Unit/integration tests, E2E browser flows, and load scripts |
| **DevOps & Containers**| Docker, Docker Compose, GitHub Actions, GHCR | Multi-stage OCI containers for Render, Railway, Fly.io, Vercel |

---

## ⚡ Quickstart

### Prerequisites
- **Node.js** >= 22
- **Docker** with Docker Compose

### 1. Clone & Start Containers
```bash
git clone https://github.com/Akshuu1/HookPilot.git
cd HookPilot
npm install          # needed for the seed script and the CLI

# Boot MongoDB, Redis, API, Worker, and Web UI
docker compose up -d
```

### 2. Seed Sample Endpoints & Events
Initialize a **demo-only** read-only workspace (`viewer` role) with rate-limited sample endpoints (`30 req/min`), historical webhook events, and delivery attempts:
```bash
npm run seed
```

### 3. Open the Dashboard
Navigate to [http://localhost:5173](http://localhost:5173) in your browser (or create a fresh account via **Sign Up** to create and edit endpoints):
* **Demo-Only Email**: `demo@hookpilot.dev` *(read-only `viewer` role)*
* **Demo-Only Password**: `Password123!`

---

### Run it in GitHub Codespaces

No local Docker needed: create a codespace from the repository, open it in **VS Code desktop** so that `localhost` ports are forwarded to your machine, then run `docker compose up -d` and `npm run seed`. Stop the codespace afterwards to save your free hours.

---

## 💻 Developer CLI Tunnel

Receive webhooks sent to a HookPilot endpoint on your own machine, without opening firewall ports. The CLI is not published to npm, so build it from this repository.

> The `hookpilot` package on the public npm registry is unrelated to this project. Do not run `npx hookpilot`.

```bash
npm run build --workspace=hookpilot

# 1. Authenticate with a workspace API key
node packages/cli/dist/index.js login --key <YOUR_WORKSPACE_API_KEY>

# 2. Forward to your development server on port 3000
node packages/cli/dist/index.js listen 3000 --endpoint <ENDPOINT_SLUG>
```

Add `--server <API_URL>` for a deployed API (default `http://localhost:4000`). While the CLI is connected, one delivery per event goes to your machine and other destinations are delivered as usual.

---

## 📡 API Overview

| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/in/:slug` | Public / HMAC | Ingestion endpoint; captures raw bytes, validates signature, fans out |
| `POST` | `/auth/register` | Public | Registers user, provisions default workspace, returns access JWT |
| `POST` | `/auth/login` | Public | Authenticates credentials, sets `httpOnly` refresh cookie |
| `POST` | `/auth/refresh` | Cookie + Origin | Rotates refresh cookie and issues access JWT (requires allowlisted `Origin`) |
| `POST` | `/auth/logout` | Cookie + Origin | Revokes session and clears refresh cookie (requires allowlisted `Origin`) |
| `GET` | `/workspaces` | Bearer | Lists user workspaces and active role (`owner`, `admin`, `member`, `viewer`) |
| `GET` | `/workspaces/:id/endpoints` | Bearer | Lists endpoints with ingest URLs, masked secrets, and retry policies |
| `POST` | `/workspaces/:id/endpoints` | Member+ | Provisions a new webhook endpoint with SSRF validation |
| `GET` | `/endpoints/:id/events` | Member+ / Viewer | Cursor-paginated events with filters (`status`, `q`, `from`, `to`, `signatureValid`) |
| `GET` | `/events/:id` | Viewer+ | Single event inspection with destination fan-out and attempt timeline |
| `POST` | `/events/:id/replay` | Member+ | Re-enqueues delivery with incremented replay count and audit log entry |
| `POST` | `/events/bulk-replay` | Member+ | Filter-based bulk replay up to 500 events in batches of 50 |
| `DELETE`| `/events/:id` | Admin+ | Deletes event and associated delivery attempts |
| `GET` | `/workspaces/:id/analytics` | Viewer+ | Totals, success rate, latency percentiles and failure clustering (cached 30s) |
| `GET` | `/metrics` | Prometheus | Prometheus scrapable metrics (`ingest_requests_total`, `queue_depth`, etc.) |
| `GET` | `/health` & `/ready` | Public | Liveness probe (`/health`) and component readiness check (`/ready`) |

---

## 🔒 Security

* Passwords hashed with bcrypt; refresh tokens rotate and live in `httpOnly` cookies.
* Signing secrets and custom destination headers are encrypted with AES-256-GCM, and header values are masked in delivery history.
* Sensitive incoming headers are redacted before storage.
* Production startup refuses example or short secrets.
* Login and register are rate-limited per client IP.

---

## 🧪 Development

```bash
npm run build       # all workspaces
npm run typecheck
npm run lint
npm test            # needs a Redis server on localhost:6379
```

CI runs these on every pull request to `main`, with a real Redis, and builds the Docker images.

---

## 📊 Local Laptop Benchmark

All numbers below are from a **local laptop benchmark** executed with **k6 v2.3.0** (`infra/loadtest/webhook-ramp.js`, 0 to 100 VUs over 30 seconds, ~250-byte JSON payload with Stripe HMAC-SHA256 verification and Redis Lua sliding-window rate limiting):

* **Machine**: Apple M3 (8 GB RAM, macOS `darwin/arm64`), running API, MongoDB 7.0, and Redis 7.2 locally in Docker over loopback.

| Metric | Baseline Run (`docs/load-test.md`) | Post-Upgrade Run (`AUDIT.md`) | Notes |
| :--- | :---: | :---: | :--- |
| **Throughput (Average)** | **602.12 req/s** | **526.4 req/s** | Sustained over 30 s ramp |
| **Total Requests** | 18,270 | 15,960 | 0–100 concurrent VUs |
| **p50 Latency (Median)** | 9.10 ms | 29.58 ms | Post-upgrade adds fan-out & filter eval |
| **p90 Latency** | 62.67 ms | 79.00 ms | Local loopback latency |
| **p95 Latency** | **108.15 ms** | **99.02 ms** | Both runs < 300 ms script threshold |
| **HTTP Failure Rate** | 0.00% | 0.00% | `POST /in/:slug` returning 202 |

These runs predate later changes to the delivery and ingest paths.

*See [Load Test Report](docs/load-test.md) and [Audit Benchmark Summary](AUDIT.md#8-ingestion-performance-benchmark--regression-analysis) for details.*

---

## ⚠️ Known Limitations

* **At-least-once delivery**: Crashes between HTTP dispatch and database persistence, worker restarts, or reconciler sweeps can deliver the same webhook more than once. Destination receivers should be idempotent.
* **No ordering guarantee**: Concurrent BullMQ workers, jittered backoff retries, and per-destination circuit breakers mean webhooks are not guaranteed to arrive in strict chronological order.
* **Free-tier hosting sleeps**: The public demo (`https://hook-pilot-inky.vercel.app` / `https://hookpilot-api-bfj0.onrender.com`) runs the API and delivery worker in one free-tier service that sleeps when idle, pausing retries until the next request; cold starts take roughly 1 minute, and free-tier memory/connection limits constrain sustained bursts.
* **Local benchmarks only**: The k6 throughput and latency numbers above were measured locally on an Apple M3 laptop over loopback and do not represent hosted multi-tenant or cross-region production performance.
* **Payload cap**: Inbound request bodies are capped at 1 MB (`HTTP 413` above limit).
* **No redirects**: A destination that answers with a redirect is treated as a failure. Use the final URL.
* **Accounts**: There is no email verification or password reset yet.
* **Retention**: Events and delivery attempts are kept until deleted, so watch database size.

---

## ⚙️ Environment Variables

Core variables are required in production (`NODE_ENV=production`); startup also refuses the example secrets from `.env.example` or any secret shorter than 32 characters without printing secret values. Feature-specific variables (OAuth, SMTP, Slack) are optional and log a disabled status if omitted.

| Variable Name | Required / Optional | Service | Description |
| :--- | :---: | :---: | :--- |
| `MONGODB_URI` | **Required** (Prod) | API & Worker | MongoDB connection URI (e.g. `mongodb+srv://...` or `mongodb://localhost:27017/hookpilot`) |
| `REDIS_URL` | **Required** (Prod) | API & Worker | Redis connection URI for BullMQ queues, pub/sub, and rate limiting |
| `JWT_ACCESS_SECRET` / `JWT_SECRET` | **Required** (Prod) | API | Secret for signing JWT access tokens ($\ge$ 32 chars, non-example in prod) |
| `JWT_REFRESH_SECRET` | **Required** (Prod) | API | Secret for signing refresh tokens ($\ge$ 32 chars, non-example in prod) |
| `COOKIE_SECRET` | **Required** (Prod) | API | Secret for signing cookies ($\ge$ 32 chars, non-example in prod) |
| `ENCRYPTION_KEY` | **Required** (Prod) | API & Worker | 32-byte hex key (64 hex chars, non-example in prod) for AES-256-GCM encryption |
| `METRICS_TOKEN` | Optional | API | Bearer token for `GET /metrics`. Without it, `/metrics` returns 404 in production |
| `PORT` | Optional (Default: `4000`) | API | Listening port for the API server |
| `NODE_ENV` | Optional (Default: `development`) | API & Worker | Environment mode: `production`, `development`, or `test` |
| `LOG_LEVEL` | Optional (Default: `info`) | API & Worker | Pino log level (`trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent`) |
| `CORS_ORIGIN` | **Required** (Prod) | API | Exact comma-separated allowed origins (no wildcards in production; default `http://localhost:5173`) |
| `COOKIE_SAME_SITE` | Optional (Default: `lax` / `none` in prod) | API | SameSite cookie attribute (`lax`, `strict`, or `none`) |
| `JWT_ACCESS_EXPIRES_IN`| Optional (Default: `15m`) | API | Expiration duration for access tokens |
| `JWT_REFRESH_EXPIRES_IN`| Optional (Default: `7d`) | API | Expiration duration for refresh tokens |
| `API_PUBLIC_URL` | Optional (Default: `http://localhost:4000`) | API | Public base URL of the API (`https://hookpilot-api-bfj0.onrender.com` in prod) |
| `FRONTEND_URL` | Optional (Default: `http://localhost:5173`) | API | Public URL of the frontend (`https://hook-pilot-inky.vercel.app` in prod) |
| `DASHBOARD_URL` | Optional (Default: `http://localhost:5173`) | API & Worker | Dashboard link included in alert notifications |
| `GITHUB_CLIENT_ID` | Optional (Feature: GitHub OAuth) | API | GitHub OAuth Client ID. Disabled if omitted. |
| `GITHUB_CLIENT_SECRET` | Optional (Feature: GitHub OAuth) | API | GitHub OAuth Client Secret. Disabled if omitted. |
| `GOOGLE_CLIENT_ID` | Optional (Feature: Google OAuth) | API | Google OAuth 2.0 Client ID. Disabled if omitted. |
| `GOOGLE_CLIENT_SECRET` | Optional (Feature: Google OAuth) | API | Google OAuth 2.0 Client Secret. Disabled if omitted. |
| `SMTP_HOST` | Optional (Feature: Email Alerts) | API & Worker | SMTP server hostname. Disabled if omitted. |
| `SMTP_PORT` | Optional (Default: `1025`) | API & Worker | SMTP server port |
| `SMTP_USER` | Optional | API & Worker | SMTP username |
| `SMTP_PASS` | Optional | API & Worker | SMTP password |
| `ALERT_FROM` | Optional (Default: `alerts@hookpilot.dev`) | API & Worker | `From:` address for alert notifications |
| `SLACK_WEBHOOK_URL` | Optional (Feature: Slack Alerts) | API & Worker | Default Slack incoming webhook URL. Disabled if omitted. |
| `WORKER_CONCURRENCY` / `CONCURRENCY` | Optional (Default: `10`) | Worker | Concurrent webhook delivery jobs per worker |
| `WORKER_HEALTH_PORT` | Optional | Worker | Optional HTTP port for worker health checks |
| `ALLOW_LOCAL_DESTINATION` | Optional (Default: `false`) | Worker | If `true`, permits delivery to private/loopback IPs (local testing only) |

---

## 📚 Documentation & Architecture Decisions

* [Architecture Guide (`docs/architecture.md`)](docs/architecture.md): Deep-dive into stream capture, BullMQ deduplication, circuit breaking, and telemetry.
* [Architectural Decision Records (`docs/decisions.md`)](docs/decisions.md): Trade-offs covering search indexing, Redis Lua rate limiting, async queues, HMAC raw bytes, and SSRF defense.
* [Production Deployment Guide (`docs/deployment.md`)](docs/deployment.md): Setup instructions for Vercel, Render, Railway, Fly.io, MongoDB Atlas, and Upstash Redis.

---

## 📄 License
MIT License — see [LICENSE](LICENSE). Created by Akshat (@Akshuu1).
