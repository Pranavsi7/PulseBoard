import { db } from "@workspace/db";
import {
  metricsTable,
  tracesTable,
  alertsTable,
  alertEventsTable,
} from "@workspace/db";
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { logger } from "./logger";

// Compute p50/p95/p99 using the nearest-rank method
function percentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  const index = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, index)];
}

// Aggregate raw traces for a project into per-minute metrics buckets.
// Called by the inline worker (falls back when Python worker isn't available).
export async function aggregateMetrics(projectId: string): Promise<void> {
  try {
    // Fetch traces from the last 10 minutes that haven't been aggregated
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const rawTraces = await db
      .select()
      .from(tracesTable)
      .where(
        and(
          eq(tracesTable.projectId, projectId),
          gte(tracesTable.timestamp, tenMinutesAgo),
        ),
      );

    if (rawTraces.length === 0) return;

    // Group by route + minute bucket
    const groups = new Map<string, typeof rawTraces>();
    for (const trace of rawTraces) {
      const bucket = new Date(trace.timestamp);
      bucket.setSeconds(0, 0);
      const key = `${trace.route}::${bucket.toISOString()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(trace);
    }

    for (const [key, traces] of groups) {
      const [route, minuteStr] = key.split("::");
      const minuteBucket = new Date(minuteStr);
      const latencies = traces.map((t) => t.latency).sort((a, b) => a - b);
      const errors = traces.filter((t) => t.statusCode >= 500).length;

      const metric = {
        id: uuidv4(),
        projectId,
        route,
        minuteBucket,
        p50: percentile(latencies, 50),
        p95: percentile(latencies, 95),
        p99: percentile(latencies, 99),
        requestCount: traces.length,
        errorRate: errors / traces.length,
      };

      // Upsert — don't duplicate for the same route+bucket
      await db
        .insert(metricsTable)
        .values(metric)
        .onConflictDoNothing();

      // Check alert thresholds for this metric
      await checkAlerts(projectId, route, metric.p99, metric.p95, metric.errorRate);
    }
  } catch (err) {
    logger.error({ err, projectId }, "Failed to aggregate metrics");
  }
}

// After aggregation, check each enabled alert to see if thresholds are breached
async function checkAlerts(
  projectId: string,
  route: string,
  p99: number,
  p95: number,
  errorRate: number,
): Promise<void> {
  try {
    const alerts = await db
      .select()
      .from(alertsTable)
      .where(
        and(eq(alertsTable.projectId, projectId), eq(alertsTable.enabled, true)),
      );

    for (const alert of alerts) {
      // If alert is route-specific, skip if route doesn't match
      if (alert.route && alert.route !== route) continue;

      let value = 0;
      switch (alert.metric) {
        case "p99_latency":
          value = p99;
          break;
        case "p95_latency":
          value = p95;
          break;
        case "error_rate":
          value = errorRate;
          break;
        default:
          continue;
      }

      if (value > alert.threshold) {
        // Record the alert event
        await db.insert(alertEventsTable).values({
          id: uuidv4(),
          alertId: alert.id,
          projectId,
          value,
          threshold: alert.threshold,
          metric: alert.metric,
          route,
        });

        logger.warn(
          { alertId: alert.id, metric: alert.metric, value, threshold: alert.threshold, route },
          "Alert threshold breached",
        );

        // Send webhook if configured
        if (alert.webhookUrl) {
          sendWebhook(alert.webhookUrl, {
            alertName: alert.name,
            metric: alert.metric,
            value,
            threshold: alert.threshold,
            route,
            projectId,
          }).catch((err) => logger.warn({ err }, "Webhook delivery failed"));
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to check alerts");
  }
}

async function sendWebhook(url: string, payload: unknown): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`Webhook responded with ${response.status}`);
  }
}
