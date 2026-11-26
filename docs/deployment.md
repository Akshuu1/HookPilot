# HookPilot Production Deployment Guide

This guide covers end-to-end deployment of HookPilot across managed cloud platforms matching the reference deployment:
* **Frontend Web Dashboard**: [Vercel](https://vercel.com) (Hobby / free tier — e.g. `https://hook-pilot-inky.vercel.app`)
* **API & Ingestion Service**: [Render](https://render.com) (`free` web service plan — e.g. `https://hookpilot-api-bfj0.onrender.com`), or [Railway](https://railway.app) / [Fly.io](https://fly.io)
* **Delivery Worker Service**: [Render](https://render.com) (`starter` worker plan, since Render background workers do not have a free tier), or Railway / Fly.io
* **Primary Database**: [MongoDB Atlas](https://www.mongodb.com/atlas) (M0 free cluster)
* **Message Broker & Cache**: Render Managed Redis (`free` plan) or [Upstash Redis](https://upstash.com) (free tier)

> [!NOTE]
> Free-tier Render web services (`plan: free`) spin down after 15 minutes of inactivity. The first HTTP request after sleep can take **~60 seconds** while the container wakes.

---

## 🏗️ Architecture Topology

```mermaid
flowchart TD
    Sender["External Webhook Sender\n(Stripe, GitHub, Shopify)"] -->|"POST /in/:slug"| API["HookPilot API & Ingestion\n(Node.js / Express / Socket.IO)\n[Render Free Web Service]"]
    
    subgraph Storage ["Managed Data & Message Layer"]
        Redis[("Render Redis Free / Upstash\n(BullMQ & Socket Pub/Sub)")]
        Mongo[("MongoDB Atlas M0\n(Events, Endpoints, Users, Audits)")]
    end

    API -->|"Enqueue Job & Cache"| Redis
    API -->|"Persist Event"| Mongo

    Worker["HookPilot Delivery Worker\n(Node.js / BullMQ Consumer)\n[Render Starter Worker]"] -->|"Consume Delivery Jobs"| Redis
    Worker -->|"Write Delivery Attempts"| Mongo
    Worker -->|"Publish Realtime Updates"| Redis
    Redis -->|"Pub/Sub to Socket Server"| API

    Browser["Web Dashboard\n[Vercel Hobby]"] -->|"HTTPS REST API & JWT"| API
    Browser <-->|"WSS Socket.IO Realtime Feed"| API

    CLI["HookPilot CLI\n(`hookpilot listen`)\n[Developer Machine]"] <-->|"WSS Tunnel Room"| API
```

---

## 1. Managed Databases Setup

### MongoDB Atlas
1. Create a free M0 cluster on [MongoDB Atlas](https://cloud.mongodb.com).
2. Create a Database User with read/write privileges (e.g. `hookpilot_app`).
3. Under **Network Access**, add `0.0.0.0/0` (or the static outbound IP ranges of your API & Worker hosts).
4. Copy the connection string:
   ```text
   mongodb+srv://hookpilot_app:<PASSWORD>@cluster0.abcde.mongodb.net/hookpilot?retryWrites=true&w=majority
   ```

### Render Redis / Upstash Redis
1. Provision Render's `free` Redis service (automatically wired in [`render.yaml`](file:///Users/BADMSOH/HookPilot/render.yaml)), or create a free Redis database on [Upstash](https://console.upstash.com).
2. Choose a region close to your API and Worker deployment.
3. For external Redis, copy the `rediss://` TLS connection URL.
   > [!NOTE]
   > BullMQ requires Redis without key eviction on job queues. Ensure maxmemory policy is set to `noeviction`.

---

## 2. Frontend Deployment on Vercel

The frontend is a Vite Single-Page Application (SPA) located at `apps/web` (reference URL: `https://hook-pilot-inky.vercel.app`, Hobby/free tier).

### Step-by-Step
1. Import your GitHub repository into [Vercel](https://vercel.com/new).
2. Configure Project Settings:
   * **Framework Preset**: `Vite`
   * **Root Directory**: `apps/web` (or leave root and configure build command below)
   * **Build Command**: `npm run build --workspace=@hookpilot/web`
   * **Output Directory**: `dist` (or `apps/web/dist` if root is repository base)
   * **Install Command**: `npm install`
3. Environment Variables:
   | Variable | Value | Description |
   | :--- | :--- | :--- |
   | `VITE_API_URL` | `https://hookpilot-api-bfj0.onrender.com` | Base public URL of your deployed HookPilot API |
4. Deploy. The included [`apps/web/vercel.json`](file:///Users/BADMSOH/HookPilot/apps/web/vercel.json) handles client-side routing rewrites (`/* -> /index.html`) and security headers.

---

## 3. API & Worker Deployment

### Option A: Render (Recommended Blueprint)
HookPilot includes a turnkey [`render.yaml`](file:///Users/BADMSOH/HookPilot/render.yaml) Blueprint.
1. In the [Render Dashboard](https://dashboard.render.com), click **New +** $\rightarrow$ **Blueprint**.
2. Connect your GitHub repository.
3. Render automatically provisions:
   * `hookpilot-api` (`plan: free`): Web service running `apps/api/Dockerfile` on port `4000` (URL pattern: `https://hookpilot-api-bfj0.onrender.com`).
   * `hookpilot-worker` (`plan: starter`): Background worker running `apps/worker/Dockerfile` (Render background workers require `starter` or higher).
   * `hookpilot-redis` (`plan: free`): Managed Redis service wired to both via private networking.
4. Supply your `MONGODB_URI`, verify `CORS_ORIGIN`, `API_PUBLIC_URL`, `FRONTEND_URL`, and `DASHBOARD_URL` match your exact Vercel/Render URLs, and let Render generate all four cryptographic secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `ENCRYPTION_KEY`).

### Option B: Railway
1. Create a New Project on [Railway](https://railway.app).
2. Add Service 1 (**API**):
   * Source: GitHub repo $\rightarrow$ Dockerfile: `apps/api/Dockerfile`
   * Networking: Expose Port `4000` $\rightarrow$ Generate Public Domain.
3. Add Service 2 (**Worker**):
   * Source: GitHub repo $\rightarrow$ Dockerfile: `apps/worker/Dockerfile`
   * No public domain required.
4. Add Service 3 (**Redis**):
   * Add Redis plugin or connect Upstash URL.
5. Set environment variables across both services.

### Option C: Fly.io
Deploy using Fly.io CLI:
```bash
# Deploy API
fly launch --dockerfile apps/api/Dockerfile --name hookpilot-api --internal-port 4000

# Deploy Worker
fly launch --dockerfile apps/worker/Dockerfile --name hookpilot-worker
```

---

## 4. Environment Variables Reference

### API Service (`apps/api`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PORT` | No | `4000` | HTTP and WebSocket listener port |
| `NODE_ENV` | **Yes** | `development` | Set to `production` in live environments |
| `LOG_LEVEL` | No | `info` | Pino log level (`info`, `warn`, `error`, `debug`) |
| `MONGODB_URI` | **Yes** | - | MongoDB connection URI (`mongodb+srv://...`) |
| `REDIS_URL` | **Yes** | - | Redis connection URL (`redis://` or `rediss://`) |
| `CORS_ORIGIN` | **Yes** | `http://localhost:5173` | Exact comma-separated origin(s), e.g. `https://hook-pilot-inky.vercel.app` (no wildcards in production) |
| `API_PUBLIC_URL` | No | `http://localhost:4000` | Public API URL, e.g. `https://hookpilot-api-bfj0.onrender.com` |
| `FRONTEND_URL` | No | `http://localhost:5173` | Public frontend URL, e.g. `https://hook-pilot-inky.vercel.app` |
| `DASHBOARD_URL` | No | `http://localhost:5173` | Dashboard URL used in alert notifications, e.g. `https://hook-pilot-inky.vercel.app` |
| `COOKIE_SAME_SITE` | No | `none` (in prod) | Cookie SameSite policy (`none` for cross-site Vercel $\rightarrow$ Render, `lax` for same-site) |
| `JWT_ACCESS_SECRET` | **Yes** | - | 32+ character unique secret (dev example values are refused in production) |
| `JWT_REFRESH_SECRET`| **Yes** | - | 32+ character unique secret (dev example values are refused in production) |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Access token lifespan |
| `JWT_REFRESH_EXPIRES_IN` | No | `7d` | Refresh token lifespan |
| `COOKIE_SECRET` | **Yes** | - | 32+ character unique secret for signing cookies (dev example values are refused in production) |
| `ENCRYPTION_KEY` | **Yes** | - | 64-character hex string (32 bytes) for AES-256-GCM encryption (dev example values are refused in production) |
| `ALLOW_LOCAL_DESTINATION` | No | `false` | Set to `false` in production to enforce strict SSRF protection |

### Delivery Worker (`apps/worker`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | **Yes** | `development` | Set to `production` |
| `LOG_LEVEL` | No | `info` | Worker log verbosity |
| `MONGODB_URI` | **Yes** | - | MongoDB connection URI (must match API) |
| `REDIS_URL` | **Yes** | - | Redis connection URL (must match API) |
| `ENCRYPTION_KEY` | **Yes** | - | 64-char hex key matching API (dev example values are refused in production) |
| `WORKER_CONCURRENCY` | No | `10` | Number of simultaneous delivery jobs processed per worker instance |
| `ALLOW_LOCAL_DESTINATION` | No | `false` | Must remain `false` in production to prevent SSRF against internal services |

### Web Frontend (`apps/web`)

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `VITE_API_URL` | **Yes** | `http://localhost:4000` | Full base URL of the deployed API service (`https://hookpilot-api-bfj0.onrender.com`) without trailing slash |

---

## 5. Security & Production Checklist

1. **Strict Origin & Cookie Protection**: Set `CORS_ORIGIN` to your exact Vercel URL (`https://hook-pilot-inky.vercel.app`) without wildcards. Cookie authentication routes (`/auth/refresh`, `/auth/logout`) reject missing or unlisted `Origin` headers.
2. **Strong Unique Secrets**: Production startup rejects the dev secrets from `.env.example` and any secret under 32 characters (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `ENCRYPTION_KEY`).
3. **Strict SSRF Protection**: Ensure `ALLOW_LOCAL_DESTINATION` is left unset or set to `false`. HookPilot resolves DNS and blocks deliveries to IPv4/IPv6 private ranges (`127.0.0.1`, `10.0.0.0/8`, `192.168.0.0/16`, AWS metadata `169.254.169.254`).
4. **Payload Size Guard**: Incoming webhooks on `/in/:slug` and JSON bodies are constrained to **1 MB**. Larger payloads are immediately rejected with HTTP 413 without memory exhaustion.
5. **Secret Redaction**: Pino loggers strictly censor passwords, API keys, tokens, HMAC secrets, and authorization headers across all log channels.
6. **HTTPS Everywhere**: Always deploy behind SSL/TLS termination. Cookie options default to `secure: true` in production with `sameSite: none` for cross-origin credentials.
7. **AES-256-GCM**: Generate a strong encryption key before booting:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

---

## 6. Seed Demo Data (Demo-Only)

To initialize a **demo-only** user and sample endpoints (never share administrative credentials in production):
```bash
MONGODB_URI="your-mongodb-uri" npm run seed
```
Demo-only credentials (read-only `viewer` workspace role; endpoints rate-limited to **30 req/min**):
* **Email**: `demo@hookpilot.dev` *(demo-only, read-only)*
* **Password**: `Password123!`
* **Endpoints**: `/in/stripe-payments`, `/in/shopify-orders`, `/in/github-actions`
