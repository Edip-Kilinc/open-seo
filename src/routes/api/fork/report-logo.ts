import { createFileRoute } from "@tanstack/react-router";
import {
  memberContext,
  sharedReportForToken,
} from "@/server/features/report-schedules/reportAccess";
import { ReportScheduleService } from "@/server/features/report-schedules/ReportScheduleService";

// Fork (report schedules): the organization's report logo, for the report
// frame (signed-in member) and the share page (`?token=<share token>`).
// Only ever embedded as <img>; the headers keep an SVG opened directly from
// running anything.
async function handleReportLogoRequest(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token");
  const organizationId = token
    ? (await sharedReportForToken(token))?.organizationId
    : (await memberContext(request))?.organizationId;
  const logo = organizationId
    ? await ReportScheduleService.getLogo(organizationId)
    : null;
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(logo.body, {
    headers: {
      "Content-Type": logo.type,
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
}

export const Route = createFileRoute("/api/fork/report-logo")({
  server: {
    handlers: { GET: ({ request }) => handleReportLogoRequest(request) },
  },
});
