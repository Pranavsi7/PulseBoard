import { pgTable, text, timestamp, integer, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { projectsTable } from "./projects";

// Aggregated metrics per route per minute — computed by the worker
export const metricsTable = pgTable("metrics", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  route: text("route").notNull(),
  minuteBucket: timestamp("minute_bucket").notNull(),
  p50: real("p50").notNull(),
  p95: real("p95").notNull(),
  p99: real("p99").notNull(),
  requestCount: integer("request_count").notNull(),
  errorRate: real("error_rate").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertMetricSchema = createInsertSchema(metricsTable).omit({
  createdAt: true,
});

export type InsertMetric = z.infer<typeof insertMetricSchema>;
export type Metric = typeof metricsTable.$inferSelect;
