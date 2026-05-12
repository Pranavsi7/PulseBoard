import { Router } from "express";
import { db } from "@workspace/db";
import {
  metricsTable,
  projectsTable,
  alertEventsTable,
} from "@workspace/db";
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router({ mergeParams: true });

// GET /api/projects/:id/metrics
router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;

    // Verify ownership
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, projectId),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const from = req.query.from
      ? new Date(req.query.from as string)
      : new Date(Date.now() - 60 * 60 * 1000); // default last 1h
    const to = req.query.to
      ? new Date(req.query.to as string)
      : new Date();
    const route = req.query.route as string | undefined;

    const conditions = [
      eq(metricsTable.projectId, projectId),
      gte(metricsTable.minuteBucket, from),
      lte(metricsTable.minuteBucket, to),
    ];

    if (route) {
      conditions.push(eq(metricsTable.route, route));
    }

    const metrics = await db
      .select()
      .from(metricsTable)
      .where(and(...conditions))
      .orderBy(metricsTable.minuteBucket);

    res.json(metrics);
  } catch (err) {
    req.log.error({ err }, "getMetrics error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/projects/:id/metrics/summary
router.get("/summary", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;

    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, projectId),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const [summary] = await db
      .select({
        totalRequests: sql<number>`coalesce(sum(${metricsTable.requestCount}), 0)`,
        avgP50: sql<number>`coalesce(avg(${metricsTable.p50}), 0)`,
        avgP95: sql<number>`coalesce(avg(${metricsTable.p95}), 0)`,
        avgP99: sql<number>`coalesce(avg(${metricsTable.p99}), 0)`,
        overallErrorRate: sql<number>`coalesce(avg(${metricsTable.errorRate}), 0)`,
        activeRoutes: sql<number>`count(distinct ${metricsTable.route})`,
      })
      .from(metricsTable)
      .where(
        and(
          eq(metricsTable.projectId, projectId),
          gte(metricsTable.minuteBucket, oneHourAgo),
        ),
      );

    const [alertCount] = await db
      .select({ count: sql<number>`count(*)` })
      .from(alertEventsTable)
      .where(
        and(
          eq(alertEventsTable.projectId, projectId),
          gte(alertEventsTable.triggeredAt, oneHourAgo),
        ),
      );

    res.json({
      totalRequests: Number(summary?.totalRequests ?? 0),
      avgP50: Number(summary?.avgP50 ?? 0),
      avgP95: Number(summary?.avgP95 ?? 0),
      avgP99: Number(summary?.avgP99 ?? 0),
      overallErrorRate: Number(summary?.overallErrorRate ?? 0),
      activeRoutes: Number(summary?.activeRoutes ?? 0),
      recentAlerts: Number(alertCount?.count ?? 0),
    });
  } catch (err) {
    req.log.error({ err }, "getMetricsSummary error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/projects/:id/metrics/endpoints
router.get("/endpoints", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;
    const limit = Math.min(Number(req.query.limit ?? 10), 50);

    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, projectId),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const endpoints = await db
      .select({
        route: metricsTable.route,
        requestCount: sql<number>`sum(${metricsTable.requestCount})`,
        avgLatency: sql<number>`avg(${metricsTable.p50})`,
        errorRate: sql<number>`avg(${metricsTable.errorRate})`,
        p99: sql<number>`max(${metricsTable.p99})`,
      })
      .from(metricsTable)
      .where(
        and(
          eq(metricsTable.projectId, projectId),
          gte(metricsTable.minuteBucket, oneHourAgo),
        ),
      )
      .groupBy(metricsTable.route)
      .orderBy(desc(sql`sum(${metricsTable.requestCount})`))
      .limit(limit);

    res.json(
      endpoints.map((e) => ({
        route: e.route,
        requestCount: Number(e.requestCount),
        avgLatency: Number(e.avgLatency),
        errorRate: Number(e.errorRate),
        p99: Number(e.p99),
      })),
    );
  } catch (err) {
    req.log.error({ err }, "getEndpointLeaderboard error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
