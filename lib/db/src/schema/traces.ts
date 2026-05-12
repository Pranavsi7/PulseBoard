import { pgTable, text, timestamp, integer, real, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { projectsTable } from "./projects";

// Raw traces before aggregation — stored briefly for auditing
export const tracesTable = pgTable("traces", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  route: text("route").notNull(),
  method: text("method").notNull(),
  statusCode: integer("status_code").notNull(),
  latency: real("latency").notNull(),
  timestamp: timestamp("timestamp").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertTraceSchema = createInsertSchema(tracesTable).omit({
  createdAt: true,
});

export type InsertTrace = z.infer<typeof insertTraceSchema>;
export type Trace = typeof tracesTable.$inferSelect;
