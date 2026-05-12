import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "@workspace/db";
import {
  alertsTable,
  alertEventsTable,
  projectsTable,
} from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router({ mergeParams: true });

// GET /api/projects/:id/alerts
router.get("/", requireAuth, async (req, res) => {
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

    const alerts = await db
      .select()
      .from(alertsTable)
      .where(eq(alertsTable.projectId, projectId))
      .orderBy(desc(alertsTable.createdAt));

    res.json(alerts);
  } catch (err) {
    req.log.error({ err }, "listAlerts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/projects/:id/alerts
router.post("/", requireAuth, async (req, res) => {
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

    const {
      name,
      metric,
      threshold,
      route,
      webhookUrl,
      emailTo,
      enabled,
    } = req.body as {
      name?: string;
      metric?: string;
      threshold?: number;
      route?: string;
      webhookUrl?: string;
      emailTo?: string;
      enabled?: boolean;
    };

    if (!name || !metric || threshold === undefined) {
      res.status(400).json({ error: "name, metric, and threshold are required" });
      return;
    }

    const validMetrics = ["p99_latency", "p95_latency", "error_rate", "request_count"];
    if (!validMetrics.includes(metric)) {
      res.status(400).json({ error: `metric must be one of: ${validMetrics.join(", ")}` });
      return;
    }

    const [alert] = await db
      .insert(alertsTable)
      .values({
        id: uuidv4(),
        projectId,
        name,
        metric: metric as any,
        threshold,
        route: route ?? null,
        webhookUrl: webhookUrl ?? null,
        emailTo: emailTo ?? null,
        enabled: enabled ?? true,
      })
      .returning();

    res.status(201).json(alert);
  } catch (err) {
    req.log.error({ err }, "createAlert error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// PUT /api/projects/:id/alerts/:alertId
router.put("/:alertId", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;
    const alertId = req.params.alertId;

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

    const [existing] = await db
      .select()
      .from(alertsTable)
      .where(
        and(eq(alertsTable.id, alertId), eq(alertsTable.projectId, projectId)),
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Alert not found" });
      return;
    }

    const { name, metric, threshold, route, webhookUrl, emailTo, enabled } =
      req.body as Partial<{
        name: string;
        metric: string;
        threshold: number;
        route: string | null;
        webhookUrl: string | null;
        emailTo: string | null;
        enabled: boolean;
      }>;

    const [updated] = await db
      .update(alertsTable)
      .set({
        name: name ?? existing.name,
        metric: (metric as any) ?? existing.metric,
        threshold: threshold ?? existing.threshold,
        route: route !== undefined ? route : existing.route,
        webhookUrl: webhookUrl !== undefined ? webhookUrl : existing.webhookUrl,
        emailTo: emailTo !== undefined ? emailTo : existing.emailTo,
        enabled: enabled !== undefined ? enabled : existing.enabled,
        updatedAt: new Date(),
      })
      .where(eq(alertsTable.id, alertId))
      .returning();

    res.json(updated);
  } catch (err) {
    req.log.error({ err }, "updateAlert error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /api/projects/:id/alerts/:alertId
router.delete("/:alertId", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;
    const alertId = req.params.alertId;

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

    await db.delete(alertsTable).where(
      and(eq(alertsTable.id, alertId), eq(alertsTable.projectId, projectId)),
    );

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "deleteAlert error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/projects/:id/alert-events
router.get("/events", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projectId = req.params.id;
    const limit = Math.min(Number(req.query.limit ?? 50), 200);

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

    const events = await db
      .select()
      .from(alertEventsTable)
      .where(eq(alertEventsTable.projectId, projectId))
      .orderBy(desc(alertEventsTable.triggeredAt))
      .limit(limit);

    res.json(events);
  } catch (err) {
    req.log.error({ err }, "listAlertEvents error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
