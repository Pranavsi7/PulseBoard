import { pgTable, text, timestamp, real, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { projectsTable } from "./projects";
import { alertsTable } from "./alerts";

// Records of when alerts were actually fired
export const alertEventsTable = pgTable("alert_events", {
  id: text("id").primaryKey(),
  alertId: text("alert_id")
    .notNull()
    .references(() => alertsTable.id, { onDelete: "cascade" }),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  triggeredAt: timestamp("triggered_at").notNull().defaultNow(),
  value: real("value").notNull(),
  threshold: real("threshold").notNull(),
  metric: text("metric").notNull(),
  route: text("route").notNull(),
  resolved: boolean("resolved").notNull().default(false),
});

export const insertAlertEventSchema = createInsertSchema(alertEventsTable);

export type InsertAlertEvent = z.infer<typeof insertAlertEventSchema>;
export type AlertEvent = typeof alertEventsTable.$inferSelect;
