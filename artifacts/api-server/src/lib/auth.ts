import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? "pulseboard-access-secret-dev";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? "pulseboard-refresh-secret-dev";
const ACCESS_EXPIRY = "15m";
const REFRESH_EXPIRY = "7d";

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
}

export function signAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRY });
}

export function signRefreshToken(payload: JwtPayload): string {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_EXPIRY });
}

export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, ACCESS_SECRET) as JwtPayload;
}

export function verifyRefreshToken(token: string): JwtPayload {
  return jwt.verify(token, REFRESH_SECRET) as JwtPayload;
}

// Middleware: require a valid JWT Bearer token in the Authorization header
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid Authorization header" });
    return;
  }

  const token = authHeader.slice(7);
  try {
    const payload = verifyAccessToken(token);
    // Attach user info to request for downstream handlers
    (req as any).user = payload;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Middleware: look up the project by X-API-Key header for trace ingestion
export async function requireApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const apiKey = req.headers["x-api-key"] as string | undefined;
  if (!apiKey) {
    res.status(401).json({ error: "Missing X-API-Key header" });
    return;
  }

  try {
    const { projectsTable } = await import("@workspace/db");
    const [project] = await db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.apiKey, apiKey))
      .limit(1);

    if (!project) {
      res.status(401).json({ error: "Invalid API key" });
      return;
    }

    (req as any).project = project;
    next();
  } catch (err) {
    res.status(500).json({ error: "Internal server error" });
  }
}
