/**
 * PulseBoard Node.js SDK
 *
 * Framework-agnostic trace ingest client for any Express/Fastify/Koa server.
 *
 * Usage (Express):
 *   import { PulseBoard } from "@pulseboard/sdk";
 *
 *   const pb = new PulseBoard({
 *     apiKey: process.env.PULSEBOARD_API_KEY,
 *     endpoint: "https://your-gateway.example.com/api/ingest",
 *   });
 *
 *   app.use(pb.middleware());
 *
 * Usage (manual):
 *   pb.trace({ route: "/api/orders", method: "POST", statusCode: 201, latency: 45 });
 */

export interface TraceRecord {
  route: string;
  method: string;
  /** HTTP status code (e.g. 200, 404, 500) */
  statusCode: number;
  /** Request duration in milliseconds */
  latency: number;
  timestamp?: number;
  meta?: Record<string, unknown>;
}

export interface PulseBoardOptions {
  /** Project API key from PulseBoard dashboard */
  apiKey: string;
  /** Full URL of the PulseBoard ingest endpoint */
  endpoint?: string;
  /** Maximum number of traces to buffer before force-flushing (default 100) */
  batchSize?: number;
  /** Milliseconds between auto-flushes (default 5000) */
  flushIntervalMs?: number;
  /** Ignore routes matching these exact strings (e.g. ["/health"]) */
  ignoreRoutes?: string[];
  /** Custom fetch implementation (useful for testing) */
  fetch?: typeof fetch;
}

const DEFAULT_ENDPOINT = "https://gateway.pulseboard.dev/api/ingest";

export class PulseBoard {
  private apiKey: string;
  private endpoint: string;
  private batchSize: number;
  private flushIntervalMs: number;
  private ignoreRoutes: Set<string>;
  private _fetch: typeof fetch;
  private buffer: TraceRecord[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: PulseBoardOptions) {
    if (!opts.apiKey) {
      throw new Error("[PulseBoard] apiKey is required");
    }
    this.apiKey = opts.apiKey;
    this.endpoint = opts.endpoint ?? DEFAULT_ENDPOINT;
    this.batchSize = opts.batchSize ?? 100;
    this.flushIntervalMs = opts.flushIntervalMs ?? 5_000;
    this.ignoreRoutes = new Set(opts.ignoreRoutes ?? ["/health", "/healthz"]);
    this._fetch = opts.fetch ?? globalThis.fetch;

    this.startAutoFlush();
  }

  /**
   * Record a single trace. Buffers locally and auto-flushes.
   */
  trace(record: TraceRecord): void {
    if (this.ignoreRoutes.has(record.route)) return;

    this.buffer.push({
      ...record,
      timestamp: record.timestamp ?? Date.now(),
    });

    if (this.buffer.length >= this.batchSize) {
      this.flush().catch(() => {});
    }
  }

  /**
   * Express/Connect-compatible middleware. Automatically records latency
   * and status code for every request.
   *
   * @example
   * app.use(pb.middleware());
   */
  middleware() {
    return (req: any, res: any, next: () => void) => {
      const start = Date.now();
      const route = req.path;

      res.on("finish", () => {
        this.trace({
          route,
          method: req.method,
          statusCode: res.statusCode,
          latency: Date.now() - start,
        });
      });

      next();
    };
  }

  /**
   * Fastify plugin factory. Register with fastify.register(pb.fastifyPlugin()).
   */
  fastifyPlugin() {
    const self = this;
    return async function pulseboardPlugin(fastify: any) {
      fastify.addHook("onSend", async (request: any, reply: any) => {
        const duration = Math.round(
          performance.now() - (request._pb_start ?? performance.now()),
        );
        self.trace({
          route: request.routerPath ?? request.url,
          method: request.method,
          status: reply.statusCode,
          duration,
        });
      });

      fastify.addHook("onRequest", async (request: any) => {
        request._pb_start = performance.now();
      });
    };
  }

  /**
   * Force-flush the buffer immediately. Call before process shutdown.
   */
  async flush(): Promise<void> {
    if (this.buffer.length === 0) return;

    const batch = this.buffer.splice(0, this.buffer.length);

    try {
      const res = await this._fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
        },
        body: JSON.stringify({ traces: batch }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        console.error(`[PulseBoard] Flush failed: ${res.status} ${text}`);
        // Re-queue on failure (best-effort)
        this.buffer.unshift(...batch);
      }
    } catch (err) {
      console.error("[PulseBoard] Flush error:", err);
      this.buffer.unshift(...batch);
    }
  }

  /**
   * Stop the auto-flush timer. Call on graceful shutdown after flush().
   */
  async shutdown(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }

  private startAutoFlush() {
    this.timer = setInterval(() => {
      this.flush().catch(() => {});
    }, this.flushIntervalMs);

    // Don't keep the process alive just for flushing
    if (this.timer.unref) this.timer.unref();
  }
}

// ─── Factory helper ───────────────────────────────────────────────────────────

export function createPulseBoard(opts: PulseBoardOptions): PulseBoard {
  return new PulseBoard(opts);
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type { PulseBoardOptions as PulseBoardConfig };
