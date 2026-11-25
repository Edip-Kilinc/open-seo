import { and, asc, eq, isNull, lte } from "drizzle-orm";
import { omit } from "remeda";
import { db } from "@/db";
import {
  projects,
  reportBranding,
  reportScheduleRuns,
  reportSchedules,
} from "@/db/schema";

// Fork (report schedules). Every project-facing query is scoped by projectId.
export type ReportSchedule = typeof reportSchedules.$inferSelect;
type ReportScheduleRun = typeof reportScheduleRuns.$inferSelect;
type Branding = typeof reportBranding.$inferSelect;

async function listSchedules(projectId: string): Promise<ReportSchedule[]> {
  return db
    .select()
    .from(reportSchedules)
    .where(eq(reportSchedules.projectId, projectId))
    .orderBy(asc(reportSchedules.createdAt));
}

async function getSchedule(
  projectId: string,
  scheduleId: string,
): Promise<ReportSchedule | null> {
  const [row] = await db
    .select()
    .from(reportSchedules)
    .where(
      and(
        eq(reportSchedules.projectId, projectId),
        eq(reportSchedules.id, scheduleId),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function upsertSchedule(
  row: typeof reportSchedules.$inferInsert & { id: string; projectId: string },
): Promise<void> {
  await db
    .insert(reportSchedules)
    .values(row)
    .onConflictDoUpdate({
      target: reportSchedules.id,
      set: omit(row, ["id", "projectId"]),
      // The caller already checked the id belongs to the project; this keeps a
      // forged id from ever crossing projects anyway.
      setWhere: eq(reportSchedules.projectId, row.projectId),
    });
}

/** Enabled schedules due at `nowIso`, with the org that owns them. */
async function listDueSchedules(nowIso: string, limit: number) {
  return db
    .select({
      schedule: reportSchedules,
      organizationId: projects.organizationId,
    })
    .from(reportSchedules)
    .innerJoin(projects, eq(projects.id, reportSchedules.projectId))
    .where(
      and(
        eq(reportSchedules.enabled, true),
        lte(reportSchedules.nextRunAt, nowIso),
        isNull(projects.archivedAt),
      ),
    )
    .orderBy(asc(reportSchedules.nextRunAt))
    .limit(limit);
}

async function setNextRunAt(scheduleId: string, nextRunAt: string) {
  await db
    .update(reportSchedules)
    .set({ nextRunAt })
    .where(eq(reportSchedules.id, scheduleId));
}

async function insertRun(run: typeof reportScheduleRuns.$inferInsert) {
  await db.insert(reportScheduleRuns).values(run).onConflictDoNothing();
}

async function listOpenRuns(projectId: string): Promise<ReportScheduleRun[]> {
  return db
    .select()
    .from(reportScheduleRuns)
    .where(
      and(
        eq(reportScheduleRuns.projectId, projectId),
        eq(reportScheduleRuns.status, "due"),
      ),
    )
    .orderBy(asc(reportScheduleRuns.dueAt))
    .limit(100);
}

/** Points the schedule at the report and closes its oldest open run. */
async function linkReport(
  projectId: string,
  scheduleId: string,
  reportId: string,
): Promise<void> {
  await db
    .update(reportSchedules)
    .set({ lastReportId: reportId })
    .where(
      and(
        eq(reportSchedules.projectId, projectId),
        eq(reportSchedules.id, scheduleId),
      ),
    );
  const [run] = await db
    .select({ id: reportScheduleRuns.id })
    .from(reportScheduleRuns)
    .where(
      and(
        eq(reportScheduleRuns.projectId, projectId),
        eq(reportScheduleRuns.scheduleId, scheduleId),
        eq(reportScheduleRuns.status, "due"),
      ),
    )
    .orderBy(asc(reportScheduleRuns.dueAt))
    .limit(1);
  if (!run) return;
  await db
    .update(reportScheduleRuns)
    .set({ reportId, status: "done" })
    .where(eq(reportScheduleRuns.id, run.id));
}

async function getBranding(organizationId: string): Promise<Branding | null> {
  const [row] = await db
    .select()
    .from(reportBranding)
    .where(eq(reportBranding.organizationId, organizationId))
    .limit(1);
  return row ?? null;
}

async function upsertBranding(row: Branding): Promise<void> {
  await db
    .insert(reportBranding)
    .values(row)
    .onConflictDoUpdate({
      target: reportBranding.organizationId,
      set: omit(row, ["organizationId"]),
    });
}

export const ReportScheduleRepository = {
  listSchedules,
  getSchedule,
  upsertSchedule,
  listDueSchedules,
  setNextRunAt,
  insertRun,
  listOpenRuns,
  linkReport,
  getBranding,
  upsertBranding,
} as const;
