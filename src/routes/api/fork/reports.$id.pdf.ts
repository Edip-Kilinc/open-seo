import { env } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";
import { authorizeReportRead } from "@/server/features/report-schedules/reportAccess";
import { textResponse } from "@/shared/report-sandbox";

// Fork (report schedules): the report as a PDF, rendered by an optional
// Gotenberg service (deploy/standalone/compose.pdf.yaml). Readable by members
// of the owning organization, or with `?token=<share token>`.

const NOT_FOUND_BODY =
  "This report does not exist or you do not have access to it.";

// The stored document is model-written; this keeps the renderer from loading
// anything but inline content, whatever the compose flags say.
const PDF_CSP =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:\">";

function withCsp(html: string): string {
  if (/<head[^>]*>/i.test(html))
    return html.replace(/<head[^>]*>/i, `$&${PDF_CSP}`);
  return html.replace(/<html[^>]*>/i, `$&<head>${PDF_CSP}</head>`);
}

async function handleReportPdfRequest(
  reportId: string,
  request: Request,
): Promise<Response> {
  const projectId = await authorizeReportRead(reportId, request);
  if (!projectId) return textResponse(NOT_FOUND_BODY, 404);

  const gotenberg = env.GOTENBERG_URL;
  if (!gotenberg) {
    return textResponse(
      "PDF export is not set up on this server. Open the report and use Export to print it as a PDF.",
      404,
    );
  }
  const html = await ReportRepository.getReportHtml(projectId, reportId);
  if (html === null) return textResponse(NOT_FOUND_BODY, 404);

  const form = new FormData();
  form.append(
    "files",
    new Blob([withCsp(html)], { type: "text/html" }),
    "index.html",
  );
  const rendered = await fetch(
    `${gotenberg.replace(/\/+$/, "")}/forms/chromium/convert/html`,
    { method: "POST", body: form },
  );
  if (!rendered.ok) {
    console.error("[report-pdf] Gotenberg answered", rendered.status);
    return textResponse(
      "The PDF could not be rendered. Use Export to print the report instead.",
      502,
    );
  }
  return new Response(rendered.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="report-${reportId}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const Route = createFileRoute("/api/fork/reports/$id/pdf")({
  server: {
    handlers: {
      GET: ({ params, request }) => handleReportPdfRequest(params.id, request),
    },
  },
});

export { handleReportPdfRequest };
