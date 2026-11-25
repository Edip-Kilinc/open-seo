import { ReportScheduleRepository } from "./ReportScheduleRepository";

/**
 * Fork (report schedules): the `report.due` event the cron emits when a
 * schedule comes due. The payload Spec 8's webhook will send.
 * @public
 */
export type ReportDueEvent = {
  type: "report.due";
  scheduleId: string;
  projectId: string;
  organizationId: string;
  templateId: string | null;
  cadence: "weekly" | "monthly";
  delivery: "webhook" | "none";
  /** The slot that came due (ISO), also the event's idempotency key. */
  dueAt: string;
};

/**
 * Records the event as a `report_schedule_runs` row, which agents poll with
 * the MCP tool list_due_reports and close with save_report's scheduleId.
 *
 * Seam for Spec 8 (alerts): when `event.delivery === "webhook"`, also send the
 * event as a signed POST to the organization's webhook here. The run row stays
 * either way, so a missed webhook can still be picked up by polling.
 */
export async function deliverReportDue(event: ReportDueEvent): Promise<void> {
  await ReportScheduleRepository.insertRun({
    id: crypto.randomUUID(),
    scheduleId: event.scheduleId,
    projectId: event.projectId,
    dueAt: event.dueAt,
    status: "due",
  });
}
