import { Redis } from "ioredis";
import { logger } from "./logger";

// Redis client singleton — used for pub/sub and stream operations
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

export const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: 1,
  enableReadyCheck: false,
  lazyConnect: true,
  retryStrategy: (times) => {
    // Exponential back-off capped at 30 s — don't spam logs in dev without Redis
    return Math.min(times * 2000, 30_000);
  },
});

let _redisErrorLogged = false;
redis.on("error", (err) => {
  // Only log once per reconnect cycle to avoid log spam in dev environments
  // where Redis is not running. The API continues to function without Redis.
  if (!_redisErrorLogged) {
    logger.warn({ err }, "Redis unavailable — stream ingestion disabled");
    _redisErrorLogged = true;
  }
});

redis.on("ready", () => {
  _redisErrorLogged = false;
  logger.info("Redis connected");
});

// Publish aggregated metric to a channel so WebSocket clients receive it
export async function publishMetricUpdate(
  projectId: string,
  payload: unknown,
): Promise<void> {
  try {
    await redis.publish(
      `metrics:${projectId}`,
      JSON.stringify(payload),
    );
  } catch (err) {
    logger.warn({ err }, "Failed to publish metric update");
  }
}

// Push raw traces to a Redis Stream for async processing by the Python worker
export async function pushTracesToStream(
  projectId: string,
  traces: unknown[],
): Promise<void> {
  try {
    const pipeline = redis.pipeline();
    for (const trace of traces) {
      pipeline.xadd(
        "traces:stream",
        "*",
        "projectId", projectId,
        "payload", JSON.stringify(trace),
      );
    }
    await pipeline.exec();
  } catch (err) {
    // Non-blocking: log and continue. Traces may be lost but the API
    // never hangs waiting for Redis.
    logger.warn({ err, projectId }, "Failed to push traces to Redis Stream");
  }
}
