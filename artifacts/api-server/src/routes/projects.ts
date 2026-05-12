import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { randomBytes } from "crypto";
import { db } from "@workspace/db";
import { projectsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

// Generate a secure random API key
function generateApiKey(): string {
  return `pb_${randomBytes(32).toString("hex")}`;
}

// GET /api/projects
router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const projects = await db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.ownerId, userId));

    res.json(projects);
  } catch (err) {
    req.log.error({ err }, "listProjects error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/projects
router.post("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const { name, description } = req.body as {
      name?: string;
      description?: string;
    };

    if (!name?.trim()) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const [project] = await db
      .insert(projectsTable)
      .values({
        id: uuidv4(),
        name: name.trim(),
        description: description ?? null,
        apiKey: generateApiKey(),
        ownerId: userId,
      })
      .returning();

    res.status(201).json(project);
  } catch (err) {
    req.log.error({ err }, "createProject error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/projects/:id
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, req.params.id),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    res.json(project);
  } catch (err) {
    req.log.error({ err }, "getProject error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// DELETE /api/projects/:id
router.delete("/:id", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, req.params.id),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    await db.delete(projectsTable).where(eq(projectsTable.id, project.id));
    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "deleteProject error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/projects/:id/rotate-key
router.post("/:id/rotate-key", requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user.userId as string;
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(
        and(
          eq(projectsTable.id, req.params.id),
          eq(projectsTable.ownerId, userId),
        ),
      )
      .limit(1);

    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }

    const [updated] = await db
      .update(projectsTable)
      .set({ apiKey: generateApiKey(), updatedAt: new Date() })
      .where(eq(projectsTable.id, project.id))
      .returning();

    res.json(updated);
  } catch (err) {
    req.log.error({ err }, "rotateApiKey error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
