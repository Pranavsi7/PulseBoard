import { Router } from "express";
import { db } from "@workspace/db";
import {
  projectsTable,
  metricsTable,
  alertEventsTable,
} from "@workspace/db";
import { eq, sql, gte, desc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

// GET /api/dashboard/overview
// Cross-project high-level summary for the authenticated user.
router.get("/overview", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // All projects owned by user
    const projects = await db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.ownerId, userId));

    const totalProjects = projects.length;

    if (totalProjects === 0) {
      res.json({
        totalProjects: 0,
        totalRequests24h: 0,
        avgErrorRate24h: 0,
        topProject: null,
        alertsFired24h: 0,
      });
      return;
    }

    const projectIds = projects.map((p) => p.id);

    // Aggregate metrics across all projects for the last 24h
    const [agg] = await db
      .select({
        totalRequests: sql<number>`coalesce(sum(${metricsTable.requestCount}), 0)`,
        avgErrorRate: sql<number>`coalesce(avg(${metricsTable.errorRate}), 0)`,
      })
      .from(metricsTable)
      .where(gte(metricsTable.minuteBucket, yesterday));

    // Project with most traffic
    const topRows = await db
      .select({
        projectId: metricsTable.projectId,
        total: sql<number>`sum(${metricsTable.requestCount})`,
      })
      .from(metricsTable)
      .where(gte(metricsTable.minuteBucket, yesterday))
      .groupBy(metricsTable.projectId)
      .orderBy(desc(sql`sum(${metricsTable.requestCount})`))
      .limit(1);

    const topProjectId = topRows[0]?.projectId ?? null;
    const topProject = topProjectId
      ? (projects.find((p) => p.id === topProjectId)?.name ?? null)
      : null;

    // Alert events in last 24h across all projects
    const [alertAgg] = await db
      .select({ count: sql<number>`count(*)` })
      .from(alertEventsTable)
      .where(gte(alertEventsTable.triggeredAt, yesterday));

    res.json({
      totalProjects,
      totalRequests24h: Number(agg?.totalRequests ?? 0),
      avgErrorRate24h: Number(agg?.avgErrorRate ?? 0),
      topProject,
      alertsFired24h: Number(alertAgg?.count ?? 0),
    });
  } catch (err) {
    req.log.error({ err }, "getDashboardOverview error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
