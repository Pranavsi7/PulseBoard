# PulseBoard

A production-grade observability platform — Datadog/New Relic-lite. Ingests HTTP traces from instrumented services, aggregates them into per-minute p50/p95/p99 metrics, and displays real-time latency charts, error rates, and endpoint leaderboards in a dark React dashboard. Configurable alert rules fire webhooks or email when thresholds are breached.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API gateway (port 8080 in dev)
- `pnpm --filter @workspace/dashboard run dev` — run the React dashboard (port 23183 in dev)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string (already configured)
- Optional env: `REDIS_URL` — for Redis Streams (gracefully skipped if missing)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 (artifacts/api-server)
- Frontend: React 19 + Vite + TanStack Query + Recharts + Tailwind v4 + wouter (artifacts/dashboard)
- DB: PostgreSQL + Drizzle ORM + TimescaleDB-ready schema
- Python Worker: Celery + Redis Streams (apps/worker)
- Validation: Zod (zod/v4), drizzle-zod
- API codegen: Orval (from OpenAPI spec → React Query hooks + Zod schemas)
- Build: esbuild (CJS bundle for API)
- SDK: @pulseboard/sdk (packages/pulseboard-sdk)

## Where things live

- `lib/api-spec/openapi.yaml` — OpenAPI 3.1 spec (source of truth for all endpoints)
- `lib/db/src/schema/index.ts` — Drizzle schema (users, projects, traces, metrics, alerts, alert_events)
- `lib/api-client-react/src/index.ts` — exports all generated hooks + setAuthTokenGetter
- `artifacts/api-server/src/routes/` — Express route handlers (auth, projects, ingest, metrics, alerts, dashboard)
- `artifacts/dashboard/src/pages/` — Login, Register, Dashboard, Projects, ProjectDetail, ProjectAlerts, Settings
- `artifacts/dashboard/src/lib/auth.tsx` — AuthContext with JWT token management
- `apps/worker/worker.py` — Celery aggregation + alert evaluation tasks
- `apps/demo-api/src/index.ts` — Instrumented demo Express API (generates synthetic traffic)
- `packages/pulseboard-sdk/src/index.ts` — Published Node.js SDK
- `infrastructure/docker/` — Dockerfiles for all services + nginx.conf
- `docker-compose.yml` — Full local stack (TimescaleDB, Redis, gateway, worker, dashboard, demo)
- `.github/workflows/` — CI (typecheck, test, docker build) + CD (Railway + Vercel)
- `docs/` — deployment-guide.md, interview-prep.md, sdk-reference.md

## Architecture decisions

- **Redis Streams over Kafka**: simpler ops, sufficient throughput for team-scale observability, already used for rate limiting
- **Separate ingest from read path**: gateway writes to Redis Stream; Python worker aggregates asynchronously; dashboards only query aggregated metrics table
- **Contract-first API**: OpenAPI spec generates Zod schemas and React Query hooks — no manual type maintenance
- **TimescaleDB hypertable**: metrics table partitioned by minute_bucket for sub-second time-range queries and automatic data tiering
- **Short-lived JWTs**: 15min access tokens, 7-day refresh tokens stored in DB for revocability

## Product

- Multi-project observability dashboard with real-time p50/p95/p99 latency tracking
- Per-endpoint breakdowns: request volume, average latency, error rate, p99 leaderboard
- Configurable alert rules per project: metric + threshold + optional route filter + webhook/email delivery
- Self-hosted: users own their data; no data leaves their infrastructure

## User preferences

- No emojis in UI
- Dark theme only (background: #0f1117)
- Dense, information-rich UI — engineer-facing, not consumer-facing
- Electric blue/violet accent (#6366f1 area)

## Gotchas

- `pnpm --filter @workspace/api-spec run codegen` must be run after any change to `lib/api-spec/openapi.yaml`
- `pnpm --filter @workspace/db run push` must be run after any schema change in `lib/db/src/schema/`
- Never run `pnpm dev` at workspace root — use workflow restart instead
- The api-server builds to `dist/index.mjs` (ESM) via esbuild
- Redis is optional in dev — the gateway silently skips stream pushes if REDIS_URL is not set
- lib/api-zod/src/index.ts must NOT re-export from `./generated/types` (causes barrel collision)
- Dashboard imports setAuthTokenGetter from `@workspace/api-client-react` (not from the /src/custom-fetch subpath)

## Pointers

- See `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
- See `docs/deployment-guide.md` for Railway + Vercel + Docker Compose deployment
- See `docs/interview-prep.md` for system design Q&A and resume bullets
- See `docs/sdk-reference.md` for SDK integration guide
