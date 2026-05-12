import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "@workspace/db";
import { tracesTable } from "@workspace/db";
import { requireApiKey } from "../lib/auth";
import { pushTracesToStream } from "../lib/redis";
import { aggregateMetrics } from "../lib/metrics";

const router = Router();

// POST /api/ingest
// Accepts batched traces from SDK-instrumented applications.
// Validated via X-API-Key → never blocks on aggregation → returns 202 quickly.
router.post("/", requireApiKey, async (req, res) => {
  try {
    const project = (req as any).project;
    const { traces } = req.body as {
      traces?: Array<{
        route: string;
        method: string;
        statusCode: number;
        latency: number;
        timestamp: string;
        metadata?: Record<string, unknown>;
      }>;
    };

    if (!Array.isArray(traces) || traces.length === 0) {
      res.status(400).json({ error: "traces must be a non-empty array" });
      return;
    }

    if (traces.length > 500) {
      res.status(400).json({ error: "Maximum 500 traces per batch" });
      return;
    }

    // Validate each trace record
    for (const trace of traces) {
      if (
        !trace.route ||
        !trace.method ||
        typeof trace.statusCode !== "number" ||
        typeof trace.latency !== "number" ||
        !trace.timestamp
      ) {
        res.status(400).json({
          error: "Each trace must have route, method, statusCode, latency, timestamp",
        });
        return;
      }
    }

    // 1. Persist raw traces to DB for auditability
    const insertRows = traces.map((t) => {
      // Accept timestamp as ISO string, unix ms number, or numeric string
      let ts: Date;
      if (typeof t.timestamp === "number") {
        ts = new Date(t.timestamp);
      } else if (/^\d+$/.test(String(t.timestamp))) {
        ts = new Date(parseInt(String(t.timestamp), 10));
      } else {
        ts = new Date(t.timestamp);
      }
      if (isNaN(ts.getTime())) ts = new Date();

      return {
        id: uuidv4(),
        projectId: project.id,
        route: t.route,
        method: t.method.toUpperCase(),
        statusCode: t.statusCode,
        latency: t.latency,
        timestamp: ts,
        metadata: t.metadata ?? null,
      };
    });

    await db.insert(tracesTable).values(insertRows);

    // 2. Push to Redis Stream for the Python worker to consume (non-blocking)
    // If Redis is unavailable, fall through to inline aggregation
    const enriched = insertRows.map((r) => ({ ...r, projectId: project.id }));
    await pushTracesToStream(project.id, enriched);

    // 3. Trigger inline aggregation as a fallback / supplement
    // Fire-and-forget: we don't await here so the response returns fast
    setImmediate(() => {
      aggregateMetrics(project.id).catch(() => {});
    });

    // Return immediately — 202 Accepted — aggregation is async
    res.status(202).json({
      accepted: traces.length,
      queued: true,
    });
  } catch (err) {
    req.log.error({ err }, "ingest error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
