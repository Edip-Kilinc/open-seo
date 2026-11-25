import { z } from "zod";
import {
  ReportScheduleService,
  reportScheduleFields,
  reportScheduleInputSchema,
} from "@/server/features/report-schedules/ReportScheduleService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

// Fork (report schedules). Uses only the app DB; no credits.
const templatesPath = (projectId: string) =>
  `/p/${projectId}/reports/templates`;

const projectOnly = { projectId: projectIdSchema } as const;
const readOnly = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
} as const;
const listOutput = z.looseObject({
  rows: z.array(z.record(z.string(), z.unknown())),
  ...optionalMetaOutputSchema,
});

export const listReportSchedulesTool = {
  name: "list_report_schedules",
  config: {
    title: "List report schedules",
    description:
      "List the project's report schedules: id, cadence (weekly/monthly), weekday or day of month, hour (UTC), template, delivery, enabled, next run and the last report written for it. Uses no credits.",
    inputSchema: projectOnly,
    outputSchema: listOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof projectOnly>>, context) => {
      const rows = await ReportScheduleService.listSchedules(args.projectId);
      return mcpResponse({
        text: rows.length
          ? rows
              .map(
                (s) =>
                  `${s.id} · ${s.cadence} · next ${s.nextRunAt} · template ${s.templateId ?? "none"} · ${s.enabled ? "enabled" : "paused"} · last report ${s.lastReportId ?? "none"}`,
              )
              .join("\n")
          : "No report schedules in this project.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          templatesPath(args.projectId),
        ),
        structuredContent: { rows },
      });
    },
  ),
};

const saveInput = {
  projectId: projectIdSchema,
  ...reportScheduleFields,
} as const;

export const saveReportScheduleTool = {
  name: "save_report_schedule",
  config: {
    title: "Save report schedule",
    description:
      "Create or change a report schedule. When it comes due, OpenSEO records a report.due event that list_due_reports returns; write the report then and save it with save_report and this scheduleId. Uses no credits.",
    inputSchema: saveInput,
    outputSchema: z.looseObject({
      id: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveInput>>, context) => {
      const { projectId, ...input } = args;
      const schedule = await ReportScheduleService.saveSchedule(
        projectId,
        reportScheduleInputSchema.parse(input),
      );
      return mcpResponse({
        text: `Saved schedule ${schedule.id} (${schedule.cadence}); next run ${schedule.nextRunAt}.`,
        meta: buildProjectMeta(context, projectId, templatesPath(projectId)),
        structuredContent: schedule,
      });
    },
  ),
};

export const listDueReportsTool = {
  name: "list_due_reports",
  config: {
    title: "List due reports",
    description:
      "List report.due events for the project that no report has answered yet (oldest first): runId, scheduleId, dueAt. For each, read the schedule's template, write the report, and call save_report with that scheduleId, which closes the oldest open event of the schedule. Uses no credits.",
    inputSchema: projectOnly,
    outputSchema: listOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof projectOnly>>, context) => {
      const runs = await ReportScheduleService.listDueRuns(args.projectId);
      const rows = runs.map((run) => ({
        runId: run.id,
        scheduleId: run.scheduleId,
        dueAt: run.dueAt,
      }));
      return mcpResponse({
        text: rows.length
          ? rows
              .map(
                (r) => `${r.dueAt} · schedule ${r.scheduleId} · run ${r.runId}`,
              )
              .join("\n")
          : "No reports are due.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          templatesPath(args.projectId),
        ),
        structuredContent: { rows },
      });
    },
  ),
};
