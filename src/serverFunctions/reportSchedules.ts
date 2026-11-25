import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import {
  ReportScheduleService,
  reportScheduleInputSchema,
} from "@/server/features/report-schedules/ReportScheduleService";
import {
  requireAuthenticatedContext,
  requireProjectContext,
} from "@/serverFunctions/middleware";

// Fork (report schedules).
const projectScopedSchema = z.object({ projectId: z.string().min(1) });

export const listReportSchedules = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => ({
    schedules: await ReportScheduleService.listSchedules(context.projectId),
  }));

export const saveReportSchedule = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema.and(reportScheduleInputSchema))
  .handler(async ({ data, context }) =>
    ReportScheduleService.saveSchedule(context.projectId, data),
  );

// Branding belongs to the organization, so it needs no project.
export const getReportBranding = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => ({
    ...(await ReportScheduleService.getBranding(context.organizationId)),
    canManage: hasOrgPermission(context.role, { organization: ["update"] }),
  }));

export const saveReportBranding = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      // ~200 KB of bytes; the service checks the decoded size exactly.
      logoBase64: z.string().max(280_000).nullable().optional(),
      brandColor: z.string().max(7).nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { organization: ["update"] });
    return ReportScheduleService.saveBranding(context.organizationId, data);
  });
