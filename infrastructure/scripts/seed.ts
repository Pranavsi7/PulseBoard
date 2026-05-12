#!/usr/bin/env tsx
/**
 * PulseBoard seed script — creates demo data for local development.
 * Run: npx tsx infrastructure/scripts/seed.ts
 *
 * Creates:
 *   - 1 demo user (demo@pulseboard.dev / password123)
 *   - 2 projects
 *   - Sample metrics for the last 2 hours
 *   - Sample alerts
 *   - Sample alert events
 */

import { drizzle } from "drizzle-orm/node-postgres";
import pkg from "pg";
import { v4 as uuidv4 } from "uuid";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

const { Pool } = pkg;

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
const db = drizzle(pool);

function generateApiKey() {
  return `pb_${randomBytes(32).toString("hex")}`;
}

function randomBetween(min: number, max: number) {
  return Math.random() * (max - min) + min;
}

const routes = [
  "/api/users",
  "/api/orders",
  "/api/products",
  "/api/auth/login",
  "/api/search",
  "/api/checkout",
  "/api/health",
];

async function main() {
  console.log("🌱 Seeding PulseBoard demo data...");

  const passwordHash = await bcrypt.hash("password123", 12);
  const userId = uuidv4();

  // 1. Create demo user
  await db.execute(
    `INSERT INTO users (id, email, password_hash, name, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING`,
    [userId, "demo@pulseboard.dev", passwordHash, "Demo User", "owner"],
  );
  console.log("✓ Created demo user: demo@pulseboard.dev / password123");

  // 2. Create projects
  const project1Id = uuidv4();
  const project2Id = uuidv4();
  const apiKey1 = generateApiKey();
  const apiKey2 = generateApiKey();

  await db.execute(
    `INSERT INTO projects (id, name, description, api_key, owner_id)
     VALUES ($1, $2, $3, $4, $5), ($6, $7, $8, $9, $10)
     ON CONFLICT DO NOTHING`,
    [
      project1Id, "Production API", "Main customer-facing REST API", apiKey1, userId,
      project2Id, "Checkout Service", "Payment and order processing service", apiKey2, userId,
    ],
  );
  console.log("✓ Created 2 projects");
  console.log(`  Project 1 API Key: ${apiKey1}`);
  console.log(`  Project 2 API Key: ${apiKey2}`);

  // 3. Seed metrics for last 2 hours (2 × 60 = 120 rows per route per project)
  const now = Date.now();
  const metricRows: unknown[] = [];

  for (const projectId of [project1Id, project2Id]) {
    for (const route of routes) {
      for (let minutesAgo = 120; minutesAgo >= 1; minutesAgo--) {
        const minuteBucket = new Date(now - minutesAgo * 60_000);
        minuteBucket.setSeconds(0, 0);

        // Simulate realistic-looking latency spikes every ~20 minutes
        const spike = minutesAgo % 20 === 0;
        const base = route === "/api/search" ? 80 : 30;
        const latency = spike
          ? randomBetween(200, 800)
          : randomBetween(base, base * 3);

        const errorRate = spike
          ? randomBetween(0.05, 0.25)
          : randomBetween(0, 0.03);

        metricRows.push({
          id: uuidv4(),
          projectId,
          route,
          minuteBucket,
          p50: latency * 0.7,
          p95: latency * 1.3,
          p99: latency * 1.8,
          requestCount: Math.floor(randomBetween(5, 150)),
          errorRate,
        });
      }
    }
  }

  // Batch insert metrics in chunks of 100
  for (let i = 0; i < metricRows.length; i += 100) {
    const chunk = metricRows.slice(i, i + 100) as any[];
    for (const m of chunk) {
      await db.execute(
        `INSERT INTO metrics (id, project_id, route, minute_bucket, p50, p95, p99, request_count, error_rate)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [m.id, m.projectId, m.route, m.minuteBucket, m.p50, m.p95, m.p99, m.requestCount, m.errorRate],
      );
    }
  }
  console.log(`✓ Seeded ${metricRows.length} metric rows`);

  // 4. Create alert configs
  const alert1Id = uuidv4();
  const alert2Id = uuidv4();

  await db.execute(
    `INSERT INTO alerts (id, project_id, name, metric, threshold, route, enabled)
     VALUES ($1,$2,$3,$4,$5,$6,$7), ($8,$9,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING`,
    [
      alert1Id, project1Id, "P99 Latency > 500ms", "p99_latency", 500, null, true,
      alert2Id, project1Id, "Error Rate > 10%", "error_rate", 0.1, null, true,
    ],
  );
  console.log("✓ Created 2 alert configurations");

  // 5. Seed a few alert events
  for (let i = 0; i < 5; i++) {
    await db.execute(
      `INSERT INTO alert_events (id, alert_id, project_id, triggered_at, value, threshold, metric, route, resolved)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
      [
        uuidv4(), alert1Id, project1Id,
        new Date(now - i * 25 * 60_000),
        randomBetween(500, 900),
        500,
        "p99_latency",
        routes[i % routes.length],
        i > 2,
      ],
    );
  }
  console.log("✓ Created 5 alert events");

  console.log("\n✅ Seed complete! Login at http://localhost:3000");
  console.log("   Email: demo@pulseboard.dev");
  console.log("   Password: password123");

  await pool.end();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
