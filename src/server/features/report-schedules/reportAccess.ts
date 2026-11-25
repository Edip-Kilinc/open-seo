import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";
import {
  SHARE_TOKEN_PATTERN,
  sharesEnabled,
} from "@/server/features/reports/shareAccess";
import { asAppError } from "@/server/lib/errors";

// Fork (report schedules): who may read a report outside the app's own routes
// (PDF, logo). Same rules as /r/<id> and /s/<token>: a member of the owning
// organization, or a live share token. Null means answer 404.

/** The shared report behind a live token, as the share page reads it. */
export async function sharedReportForToken(token: string | null) {
  if (!token || !SHARE_TOKEN_PATTERN.test(token)) return null;
  if (!(await sharesEnabled())) return null;
  const report = await ReportRepository.getSharedReportByToken(token);
  return report && !report.archived ? report : null;
}

/** The signed-in caller, or null when there is no session. */
export async function memberContext(request: Request) {
  try {
    return await resolveUserContextFromHeaders(request.headers);
  } catch (error) {
    if (asAppError(error)?.code !== "UNAUTHENTICATED") throw error;
    return null;
  }
}

/** The report's project when the request may read it, else null. */
export async function authorizeReportRead(
  reportId: string,
  request: Request,
): Promise<string | null> {
  const token = new URL(request.url).searchParams.get("token");
  if (token) {
    const shared = await sharedReportForToken(token);
    return shared?.id === reportId ? shared.projectId : null;
  }
  const context = await memberContext(request);
  if (!context) return null;
  const projectId = await ReportRepository.getReportProjectId(reportId);
  if (!projectId) return null;
  const project = await ProjectRepository.getProjectForOrganization(
    projectId,
    context.organizationId,
  );
  return project ? projectId : null;
}
