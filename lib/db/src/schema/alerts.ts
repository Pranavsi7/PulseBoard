import { pgTable, text, timestamp, real, boolean, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { projectsTable } from "./projects";

export const alertMetricEnum = pgEnum("alert_metric", [
  "p99_latency",
  "p95_latency",
  "error_rate",
  "request_count",
]);

export const alertsTable = pgTable("alerts", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  metric: alertMetricEnum("metric").notNull(),
  threshold: real("threshold").notNull(),
  route: text("route"),
  webhookUrl: text("webhook_url"),
  emailTo: text("email_to"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertAlertSchema = createInsertSchema(alertsTable).omit({
  createdAt: true,
  updatedAt: true,
});

export type InsertAlert = z.infer<typeof insertAlertSchema>;
export type Alert = typeof alertsTable.$inferSelect;
