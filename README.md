# PulseBoard

**Production-grade observability platform** — a Datadog/New Relic-lite for your own APIs.

Real-time API latency tracking (p50/p95/p99), error rates, endpoint leaderboards, and configurable alerting with webhook delivery. Built with React + Node.js/Express + Python + TimescaleDB + Redis Streams.

---
<img width="1915" height="958" alt="image" src="https://github.com/user-attachments/assets/227979b6-f7da-4af5-91fa-b1730b7c055c" />

## What it does

| Feature | Description |
|---|---|
| **Trace ingest** | SDKs send HTTP traces (route, method, status, duration) to the gateway |
| **Metric aggregation** | Python worker aggregates raw traces into per-minute p50/p95/p99 buckets |
| **Real-time dashboard** | React frontend shows latency charts, error rates, endpoint leaderboards |
| **Alert rules** | Configure threshold-based alerts; fire webhooks or email on breach |
| **Multi-project** | Each project gets an API key; one account can monitor many services |

---

## Quick Start (Docker Compose)

```bash
# 1. Clone and configure
git clone https://github.com/yourorg/pulseboard.git
cd pulseboard
cp .env.example .env
# Edit .env — set strong JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, and passwords

# 2. Start the full stack
docker compose up --build

# 3. Seed demo data (optional)
docker exec -it pulseboard_gateway npx tsx infrastructure/scripts/seed.ts

# 4. Open the dashboard
open http://localhost:3000
# Login: demo@pulseboard.dev / password123
```

Services:
- **Dashboard** → http://localhost:3000
- **Gateway API** → http://localhost:4000/api/healthz
- **Demo API** → http://localhost:5001/health

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                          Browser                                │
│                    React Dashboard (Vite)                       │
└────────────────────────────┬────────────────────────────────────┘
                             │ HTTPS / REST
┌────────────────────────────▼────────────────────────────────────┐
│                     Gateway (Express 5)                         │
│   /api/auth  /api/projects  /api/ingest  /api/metrics           │
│   /api/alerts  /api/dashboard                                   │
└──────────┬─────────────────────────────┬───────────────────────┘
           │ SQL (Drizzle ORM)           │ Redis XADD
┌──────────▼────────────┐   ┌───────────▼────────────────────────┐
│  TimescaleDB          │   │  Redis Streams                      │
│  users, projects,     │   │  "pulseboard:traces"                │
│  metrics, alerts,     │   └───────────┬────────────────────────┘
│  alert_events         │               │ XREADGROUP
└──────────▲────────────┘   ┌───────────▼────────────────────────┐
           │                │  Python Worker (Celery)             │
           └────────────────│  - Aggregates traces → metrics      │
                SQL UPSERT  │  - Evaluates alert rules            │
                            │  - Fires webhooks / email           │
                            └────────────────────────────────────┘

Your instrumented service uses the SDK:
  app.use(pb.middleware())  →  POST /api/ingest  →  Redis Stream  →  Worker
```

---

## Repository Structure

```
.
├── artifacts/
│   ├── api-server/          # Express 5 gateway (Node.js)
│   └── dashboard/           # React + Vite frontend
├── apps/
│   ├── worker/              # Python Celery aggregation worker
│   └── demo-api/            # Instrumented demo Express API
├── lib/
│   ├── db/                  # Drizzle ORM schema + migrations
│   ├── api-spec/            # OpenAPI 3.1 spec (source of truth)
│   ├── api-zod/             # Generated Zod schemas
│   └── api-client-react/    # Generated React Query hooks
├── packages/
│   └── pulseboard-sdk/      # Published Node.js SDK (@pulseboard/sdk)
├── infrastructure/
│   ├── docker/              # Dockerfiles + nginx config
│   └── scripts/             # DB init SQL + seed script
├── .github/workflows/       # CI (typecheck, test, docker build) + CD (Railway + Vercel)
├── docker-compose.yml
└── .env.example
```

---

## SDK Usage

Install in any Node.js service:

```bash
npm install @pulseboard/sdk
```

```typescript
import { PulseBoard } from "@pulseboard/sdk";

const pb = new PulseBoard({
  apiKey: process.env.PULSEBOARD_API_KEY,
  endpoint: "https://your-gateway.example.com/api/ingest",
});

// Express middleware — records latency + status for every request
app.use(pb.middleware());

// Graceful shutdown
process.on("SIGTERM", async () => {
  await pb.shutdown();
  process.exit(0);
});
```

Manual tracing:

```typescript
pb.trace({
  route: "/api/checkout",
  method: "POST",
  status: 201,
  duration: 87,  // milliseconds
});
```

---

## Development Setup

### Prerequisites

- Node.js 24+
- pnpm 9+
- PostgreSQL 15+ (or Docker)
- Redis 7+ (or Docker)

### Local dev

```bash
# Install dependencies
pnpm install

# Set env vars
cp .env.example .env
# Fill in DATABASE_URL and REDIS_URL

# Push database schema
pnpm --filter @workspace/db run push

# Start the API gateway
pnpm --filter @workspace/api-server run dev

# Start the dashboard (separate terminal)
pnpm --filter @workspace/dashboard run dev

# Start the Python worker (separate terminal)
cd apps/worker
pip install -r requirements.txt
celery -A worker worker --loglevel=debug -B

# Start the demo API (separate terminal)
PULSEBOARD_API_KEY=pb_your_key pnpm --filter @workspace/demo-api run dev
```

### Key commands

| Command | Description |
|---|---|
| `pnpm run typecheck` | Full TypeScript check across all packages |
| `pnpm run build` | Build all packages |
| `pnpm --filter @workspace/api-spec run codegen` | Regenerate API hooks from OpenAPI spec |
| `pnpm --filter @workspace/db run push` | Push schema changes to DB |
| `npx tsx infrastructure/scripts/seed.ts` | Seed demo data |

---

## API Reference

Base URL: `https://your-gateway.example.com/api`

### Authentication

All protected endpoints require:
```
Authorization: Bearer <access_token>
```

Tokens expire in 15 minutes. Use `POST /api/auth/refresh` to rotate.

### Key Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/auth/register` | Create account |
| `POST` | `/auth/login` | Get access + refresh tokens |
| `GET` | `/auth/me` | Current user |
| `GET` | `/projects` | List projects |
| `POST` | `/projects` | Create project |
| `GET` | `/projects/:id/metrics` | Get raw metrics |
| `GET` | `/projects/:id/metrics/summary` | Aggregated summary |
| `GET` | `/projects/:id/metrics/endpoints` | Endpoint leaderboard |
| `POST` | `/ingest` | Ingest traces (SDK only, uses API key) |
| `GET` | `/projects/:id/alerts` | List alert rules |
| `POST` | `/projects/:id/alerts` | Create alert rule |
| `GET` | `/projects/:id/alerts/events` | Recent alert events |
| `GET` | `/dashboard/overview` | Cross-project summary |

Full spec: `lib/api-spec/openapi.yaml`

---

## Deployment

### Railway (recommended for backend)

1. Create a Railway project
2. Add a PostgreSQL plugin (TimescaleDB extension available)
3. Add a Redis plugin
4. Connect this repo → Railway auto-deploys `Dockerfile.gateway`
5. Set environment variables (see `.env.example`)
6. Deploy the Python worker as a separate Railway service using `Dockerfile.worker`

### Vercel (dashboard)

```bash
# Install Vercel CLI
npm i -g vercel

# Build and deploy
cd artifacts/dashboard
vercel --prod
```

Set `VITE_API_URL` to your Railway gateway URL in Vercel environment settings.

### Environment Variables for Production

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | TimescaleDB/Postgres connection string |
| `REDIS_URL` | Yes | Redis connection string |
| `JWT_ACCESS_SECRET` | Yes | 64+ char random string |
| `JWT_REFRESH_SECRET` | Yes | 64+ char random string (different from access) |
| `VITE_API_URL` | Yes (frontend) | Gateway base URL |
| `SMTP_HOST` | No | Enable email alerts |
| `CORS_ORIGIN` | Yes | Dashboard domain |

Generate secrets:
```bash
openssl rand -hex 64
```

---

## TimescaleDB Hypertable (production optimization)

After running schema migrations, convert the metrics table to a hypertable for dramatically faster time-range queries:

```sql
SELECT create_hypertable('metrics', 'minute_bucket', if_not_exists => TRUE);
```

See `infrastructure/scripts/init-timescale.sql` for details.

---

## Security Considerations

- JWT access tokens expire in 15 minutes; refresh tokens in 7 days
- API keys are hashed in transit (compare only via project lookup)
- Rate limiting: 100 req/min globally, 20 req/min per IP on auth endpoints
- All inputs validated with Zod schemas generated from the OpenAPI spec
- CORS is restricted to `CORS_ORIGIN` env var in production

---

