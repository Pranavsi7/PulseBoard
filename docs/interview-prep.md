# PulseBoard — Interview Preparation Guide

Use this document to talk confidently about PulseBoard in system design interviews, engineering interviews, and technical conversations. Every answer is grounded in how PulseBoard actually works.

---

## Elevator Pitch (30 seconds)

> "PulseBoard is a self-hosted observability platform I built from scratch — think Datadog lite. It ingests HTTP traces from instrumented services via a Node.js gateway, streams them to a Python worker via Redis Streams for percentile aggregation, and stores the results in TimescaleDB. A React dashboard shows real-time latency charts (p50/p95/p99), error rates, and endpoint leaderboards. The system fires webhook/email alerts when user-configured thresholds are breached."

---

## System Design Walkthrough

### High-Level Architecture

```
SDK → Gateway → Redis Stream → Worker → TimescaleDB → Gateway → Dashboard
```

1. **SDK** (Node.js) wraps any Express/Fastify app. It buffers traces locally (100 traces or 5 seconds) and POSTs batches to the gateway's `/api/ingest` endpoint.

2. **Gateway** (Express 5 + TypeScript) authenticates the API key, validates the payload with Zod, upserts raw traces to Postgres, and pushes to a Redis Stream (`pulseboard:traces`) asynchronously. It never blocks the SDK response on the stream write.

3. **Redis Stream** (`XADD` / `XREADGROUP`) decouples ingestion from aggregation. The consumer group (`pulseboard_worker`) ensures exactly-once processing — each message is ACKed only after successful DB write.

4. **Python Worker** (Celery + SQLAlchemy) polls the stream every 30 seconds, computes per-minute percentile buckets using the [method from Statistics.com](https://www.statisticshowto.com/percentile-formula/), and upserts results into the `metrics` table. A separate beat task evaluates alert rules every 60 seconds.

5. **TimescaleDB** stores the `metrics` table as a hypertable partitioned by `minute_bucket`. This gives automatic data lifecycle management and sub-second range queries over millions of rows.

6. **Dashboard** (React + TanStack Query + Recharts) polls the gateway for aggregated metrics every 30 seconds. Auth uses short-lived JWTs (15 min access, 7 day refresh).

---

## Common Interview Questions

### "Why Redis Streams instead of Kafka?"

Redis Streams are a great fit here because:
- **Simplicity**: One fewer infrastructure component — Redis already handles the alert rate-limit state
- **Consumer groups**: Give us the delivery semantics (at-least-once) we need without Kafka's operational complexity
- **Throughput**: At typical SaaS scale (<10k traces/sec), Redis Streams comfortably handles the load in a single instance
- **Trade-off I'm aware of**: For >100k traces/sec or multi-datacenter fan-out, Kafka is the better choice. PulseBoard is designed for a team's internal observability, not a multi-tenant SaaS product handling Twitter-scale traffic.

### "Why TimescaleDB over plain Postgres?"

- The `metrics` table has an implicit time dimension (`minute_bucket`)
- TimescaleDB hypertables partition data automatically by time — queries like "last 1 hour" hit only the relevant chunk
- Compression policies let you auto-compress chunks older than 7 days (~90% size reduction)
- We use standard SQL + Drizzle ORM — there's no TimescaleDB-specific query language to learn
- Plain Postgres would also work for <1M rows/month; hypertable is the 10x path

### "How do you compute percentiles?"

In the Python worker (`worker.py`):
1. Collect all `duration` values for a (project, route, minute_bucket) window
2. Sort them
3. Apply the formula: `p = sorted[floor(k)] + frac(k) * (sorted[ceil(k)] - sorted[floor(k)])` where `k = percentile/100 * (n-1)`

This is the same algorithm used by Prometheus and Datadog. It requires the full distribution, so we can only compute exact percentiles within a single worker's batch. For distributed percentiles across sharded workers, the HdrHistogram or t-digest algorithms are better choices.

### "What happens if the worker crashes mid-aggregation?"

- Celery tasks are configured with `acks_late=True` — messages are only acknowledged after the task commits successfully
- If the worker dies before ACKing, Redis re-delivers the message to another consumer in the group
- The DB upsert uses `ON CONFLICT DO UPDATE` — re-processing the same traces produces the same results (idempotent)
- The only data loss scenario is if the Redis Stream itself loses data (not flushed to AOF) — mitigated by `appendonly yes`

### "How do alerts work?"

The Celery beat scheduler fires `evaluate_all_alerts` every 60 seconds:
1. Fetch all enabled alerts from Postgres
2. For each alert, query the last 5 minutes of metrics with the appropriate aggregation (AVG p99, AVG error_rate, etc.)
3. If the value exceeds the threshold, insert an `alert_event` row and dispatch a `fire_webhook` or `send_alert_email` sub-task
4. Sub-tasks use Tenacity for retry-with-backoff

**Limitation I'm aware of**: The current design can fire duplicate alerts within the same 5-minute window. Production systems add a cooldown period tracked in Redis (or a `last_fired_at` column on the alert).

### "How does authentication work?"

- Register/login endpoints return a short-lived JWT access token (15 min) and a longer-lived refresh token (7 days)
- The refresh token is stored in the DB so we can revoke it (unlike pure JWTs)
- The frontend stores both in `localStorage` (trade-off: XSS risk vs. httpOnly cookie complexity in a non-same-origin setup)
- `setAuthTokenGetter` from the API client library injects the token into every request via a Bearer header
- API routes use `requireAuth` middleware that verifies the JWT signature and attaches `req.user`

### "What would you do differently at 10x scale?"

1. **Ingest**: Separate the ingest path from the read path — dedicated ingest servers that only write to Kafka, never touch the DB
2. **Worker**: Switch from per-minute polling to micro-batch streaming (Faust or Bytewax) for sub-second aggregation
3. **Storage**: Shard the metrics table by `project_id` — each large customer gets their own partition
4. **Query**: Add a read replica for dashboard queries so they don't compete with write traffic
5. **Auth**: Move to httpOnly cookies or a dedicated auth service (Ory Kratos) instead of localStorage JWTs

---

## Resume Bullets

Copy and adapt these:

```
• Built PulseBoard, a full-stack observability platform (Datadog-lite) from scratch: 
  Express 5 gateway, React dashboard, Python Celery worker, TimescaleDB, Redis Streams.

• Designed a trace ingest pipeline handling real-time p50/p95/p99 latency aggregation 
  using Redis Streams consumer groups for exactly-once processing at scale.

• Implemented an end-to-end alert system: threshold rules stored in Postgres, evaluated 
  every 60 seconds by a scheduled Celery task, with webhook and SMTP delivery plus retry-with-backoff.

• Published @pulseboard/sdk, a zero-dependency Node.js tracing library with Express 
  middleware, Fastify plugin, and configurable batching/flush semantics.

• Wrote a contract-first API using OpenAPI 3.1 with auto-generated Zod validation schemas 
  and React Query hooks via Orval codegen — eliminating manual type maintenance across the stack.

• Set up GitHub Actions CI/CD: TypeScript type checking, PostgreSQL integration tests, 
  Docker image builds, and automated deployment to Railway + Vercel on main branch push.

• Modeled the metrics table as a TimescaleDB hypertable partitioned by minute_bucket, 
  enabling sub-second range queries across millions of rows with automatic data tiering.
```

---

## Talking Points for Behavioral Questions

### "Tell me about a technical challenge you overcame."

> "The trickiest part was making sure metric aggregation was idempotent. If the Python worker crashed mid-batch, we'd re-deliver the same traces from Redis. I solved this by using `ON CONFLICT DO UPDATE` in the SQL upsert, plus Celery's `acks_late=True` mode so messages are only acknowledged after a successful commit. This made the whole pipeline safe to retry without producing double-counted data."

### "Tell me about a design trade-off you made."

> "I chose Redis Streams over Kafka for the trace queue. It's simpler to operate — one fewer moving part — and the throughput is more than sufficient for team-scale usage. The trade-off is that Redis Streams don't support multi-datacenter replication or log compaction, so if PulseBoard ever needed to become a multi-tenant SaaS product, I'd need to migrate to Kafka. I documented this trade-off in the architecture section of the README."

### "How do you ensure code quality?"

> "The codebase uses a contract-first approach: the OpenAPI spec is the single source of truth, and Zod validation schemas plus React Query hooks are generated from it. That means you can't have a type mismatch between the API and the client — the codegen won't compile. TypeScript strict mode catches most of the rest, and the GitHub Actions CI runs a full typecheck plus PostgreSQL integration tests on every PR."

---

## Questions to Ask Interviewers

These show depth of thinking:

1. "How does your team currently handle p99 latency monitoring — do you have per-route granularity, or just service-level aggregates?"
2. "What's the retention window for your observability data, and how do you handle the storage cost at scale?"
3. "How do you balance alert sensitivity vs. noise — do you use static thresholds or anomaly detection?"
4. "Is your alerting pipeline synchronous with the metric evaluation, or do you have a separate streaming layer?"
