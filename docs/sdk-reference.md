# PulseBoard SDK Reference

`@pulseboard/sdk` — Official Node.js SDK for instrumenting your services with PulseBoard.

## Installation

```bash
npm install @pulseboard/sdk
# or
pnpm add @pulseboard/sdk
```

## Quick Start

```typescript
import { PulseBoard } from "@pulseboard/sdk";
import express from "express";

const app = express();

const pb = new PulseBoard({
  apiKey: process.env.PULSEBOARD_API_KEY!,
  endpoint: "https://api.yourpulseboard.com/api/ingest",
});

// Add before your routes — records every request automatically
app.use(pb.middleware());

// Your routes
app.get("/api/users", (req, res) => res.json({ users: [] }));

// Graceful shutdown — flushes buffered traces
process.on("SIGTERM", async () => {
  await pb.shutdown();
  process.exit(0);
});

app.listen(3000);
```

## Configuration Options

```typescript
const pb = new PulseBoard({
  // Required: your project API key from PulseBoard dashboard
  apiKey: "pb_abc123...",

  // Where to send traces (default: https://gateway.pulseboard.dev/api/ingest)
  endpoint: "https://api.yourpulseboard.com/api/ingest",

  // Buffer size before force-flush (default: 100)
  batchSize: 50,

  // Auto-flush interval in ms (default: 5000)
  flushIntervalMs: 3000,

  // Routes to skip (default: ["/health", "/healthz"])
  ignoreRoutes: ["/health", "/metrics", "/favicon.ico"],

  // Custom fetch (useful for testing with mocks)
  fetch: globalThis.fetch,
});
```

## API Reference

### `new PulseBoard(options)`

Creates a new PulseBoard client. Starts the auto-flush timer immediately.

### `pb.middleware()`

Returns an Express/Connect-compatible middleware function. Automatically records:
- `route` — normalized path (e.g. `/api/users`)
- `method` — HTTP method
- `status` — response status code
- `duration` — request latency in milliseconds

```typescript
app.use(pb.middleware());
```

### `pb.fastifyPlugin()`

Returns a Fastify plugin. Register with `fastify.register()`:

```typescript
import Fastify from "fastify";
import { PulseBoard } from "@pulseboard/sdk";

const app = Fastify();
const pb = new PulseBoard({ apiKey: "pb_..." });

await app.register(pb.fastifyPlugin());
```

### `pb.trace(record)`

Manually record a trace event. Useful for non-HTTP workloads (background jobs, queue consumers):

```typescript
const start = Date.now();
await processOrder(orderId);
pb.trace({
  route: "/jobs/process-order",
  method: "JOB",
  status: 200,
  duration: Date.now() - start,
});
```

**Parameters:**

| Field | Type | Required | Description |
|---|---|---|---|
| `route` | `string` | Yes | Route/path identifier |
| `method` | `string` | Yes | HTTP method or custom label |
| `status` | `number` | Yes | HTTP status code (use 200 for success) |
| `duration` | `number` | Yes | Duration in milliseconds |
| `timestamp` | `number` | No | Unix timestamp in ms (default: now) |
| `meta` | `object` | No | Arbitrary metadata (not currently indexed) |

### `pb.flush()`

Force-flush the internal buffer immediately. Returns a Promise.

```typescript
await pb.flush();
```

### `pb.shutdown()`

Stop the auto-flush timer and flush all buffered traces. Call before process exit.

```typescript
process.on("SIGTERM", async () => {
  await pb.shutdown();
  process.exit(0);
});
```

## Framework Examples

### Express + TypeScript

```typescript
import express from "express";
import { PulseBoard } from "@pulseboard/sdk";

const pb = new PulseBoard({ apiKey: process.env.PULSEBOARD_API_KEY! });
const app = express();

app.use(pb.middleware());
```

### Fastify

```typescript
import Fastify from "fastify";
import { PulseBoard } from "@pulseboard/sdk";

const app = Fastify({ logger: true });
const pb = new PulseBoard({ apiKey: process.env.PULSEBOARD_API_KEY! });

await app.register(pb.fastifyPlugin());
```

### Koa

```typescript
import Koa from "koa";
import { PulseBoard } from "@pulseboard/sdk";

const app = new Koa();
const pb = new PulseBoard({ apiKey: process.env.PULSEBOARD_API_KEY! });

app.use(async (ctx, next) => {
  const start = Date.now();
  await next();
  pb.trace({
    route: ctx.path,
    method: ctx.method,
    status: ctx.status,
    duration: Date.now() - start,
  });
});
```

### Next.js Middleware

```typescript
// middleware.ts
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { PulseBoard } from "@pulseboard/sdk";

const pb = new PulseBoard({ apiKey: process.env.PULSEBOARD_API_KEY! });

export function middleware(request: NextRequest) {
  const start = Date.now();
  const response = NextResponse.next();

  response.headers.set("x-pb-start", start.toString());

  // Note: record in route handlers for accurate timing
  return response;
}
```

## Troubleshooting

### Traces not appearing in dashboard

1. Check your `apiKey` — copy it from the project settings page
2. Verify the `endpoint` URL is reachable from your service: `curl https://api.yourpulseboard.com/api/healthz`
3. Enable debug logging: set `LOG_LEVEL=debug` in your service
4. Check for errors in the flush: add a catch handler

```typescript
pb.flush().catch(console.error);
```

### High memory usage

Reduce `batchSize` or `flushIntervalMs` to flush more frequently:

```typescript
const pb = new PulseBoard({
  apiKey: "pb_...",
  batchSize: 20,          // flush every 20 traces
  flushIntervalMs: 2000,  // flush every 2 seconds
});
```

### Traces causing latency in responses

The SDK is fully non-blocking — traces are buffered in memory and flushed asynchronously. The `res.on("finish", ...)` callback fires after the response is sent to the client. There should be zero added latency.

If you see latency, it's likely the initial dependency optimization in Vite (dev mode only).
