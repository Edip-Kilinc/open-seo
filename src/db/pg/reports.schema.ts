import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./app.schema";
import { organization } from "./better-auth-schema";
import { reportTemplates } from "./report-templates.schema";

// Timestamps are stored as *text* (same column shape as the SQLite schema); see
// the note in pg/app.schema.ts. `isoNow` matches `new Date().toISOString()` so
// DB-defaulted and app-written values sort together lexicographically.
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Postgres mirror of the reports table. Column notes: see ../reports.schema.ts.
export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    html: text("html").notNull(),
    skill: text("skill"),
    templateId: text("template_id"),
    createdBy: text("created_by").notNull(),
    createdByUserId: text("created_by_user_id").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    shareToken: text("share_token"),
    sharedAt: text("shared_at"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    index("reports_project_updated_idx").on(
      table.projectId,
      table.updatedAt,
      table.id,
      table.sizeBytes,
    ),
    uniqueIndex("reports_share_token_idx").on(table.shareToken),
  ],
);

// Fork (report schedules): Postgres mirror, notes in ../reports.schema.ts.
export const reportSchedules = pgTable(
  "report_schedules",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    templateId: text("template_id").references(() => reportTemplates.id, {
      onDelete: "set null",
    }),
    cadence: text("cadence", { enum: ["weekly", "monthly"] }).notNull(),
    weekday: integer("weekday"),
    dayOfMonth: integer("day_of_month"),
    hourUtc: integer("hour_utc").notNull(),
    nextRunAt: text("next_run_at").notNull(),
    delivery: text("delivery", { enum: ["webhook", "none"] }).notNull(),
    enabled: boolean("enabled").notNull(),
    lastReportId: text("last_report_id"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    index("report_schedules_project_idx").on(table.projectId),
    index("report_schedules_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

export const reportScheduleRuns = pgTable(
  "report_schedule_runs",
  {
    id: text("id").primaryKey(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => reportSchedules.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    dueAt: text("due_at").notNull(),
    reportId: text("report_id"),
    status: text("status", { enum: ["due", "done"] }).notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("report_schedule_runs_due_idx").on(
      table.scheduleId,
      table.dueAt,
    ),
    index("report_schedule_runs_project_idx").on(table.projectId, table.status),
  ],
);

export const reportBranding = pgTable("report_branding", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  logoType: text("logo_type", { enum: ["image/png", "image/svg+xml"] }),
  brandColor: text("brand_color"),
  updatedAt: text("updated_at").notNull(),
});
