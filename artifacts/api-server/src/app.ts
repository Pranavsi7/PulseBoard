import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

// HTTP request logger — redacts auth headers automatically
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// CORS — allow all origins in dev; lock down in prod via CORS_ORIGIN env var
const corsOrigin = process.env.CORS_ORIGIN ?? "*";
app.use(cors({ origin: corsOrigin, credentials: corsOrigin !== "*" }));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting — simple in-memory token bucket per IP
// For production, use Redis-backed rate limiting (e.g. express-rate-limit + ioredis store)
const requestCounts = new Map<string, { count: number; resetAt: number }>();
app.use((req, res, next) => {
  const ip = req.ip ?? "unknown";
  const now = Date.now();
  const window = 60_000; // 1 minute
  const limit = 300;     // 300 req/min per IP

  const entry = requestCounts.get(ip);
  if (!entry || entry.resetAt < now) {
    requestCounts.set(ip, { count: 1, resetAt: now + window });
    next();
    return;
  }

  entry.count++;
  if (entry.count > limit) {
    res.status(429).json({ error: "Too many requests" });
    return;
  }

  next();
});

// All API routes under /api
app.use("/api", router);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Centralized error handler — must have 4 params so Express recognises it
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    logger.error({ err }, "Unhandled error");
    res.status(500).json({ error: "Internal server error" });
  },
);

export default app;
