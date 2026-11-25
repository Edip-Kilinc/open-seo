import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleReportPdfRequest } from "@/routes/api/fork/reports.$id.pdf";
import { AppError } from "@/server/lib/errors";

// Fork (report schedules). GOTENBERG_URL is set, so a 404 here can only come
// from the access check, never from "PDF export is not set up".
const mocks = vi.hoisted(() => ({
  resolveUserContextFromHeaders: vi.fn(),
  getProjectForOrganization: vi.fn(),
  getReportProjectId: vi.fn(),
  getReportHtml: vi.fn(),
  getSharedReportByToken: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: { GOTENBERG_URL: "http://gotenberg:3000" },
}));
vi.mock("@/server/lib/runtime-env", () => ({
  usesBetterAuthServer: () => Promise.resolve(true),
}));
vi.mock("@/middleware/ensure-user/resolve", () => ({
  resolveUserContextFromHeaders: mocks.resolveUserContextFromHeaders,
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {
    getProjectForOrganization: mocks.getProjectForOrganization,
  },
}));
vi.mock("@/server/features/reports/repositories/ReportRepository", () => ({
  ReportRepository: mocks,
}));

const TOKEN = "a".repeat(32);
const pdfRequest = (query = "") =>
  new Request(`https://app.example.com/api/fork/reports/report-1/pdf${query}`);

beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.resolveUserContextFromHeaders.mockRejectedValue(
    new AppError("UNAUTHENTICATED"),
  );
  mocks.getReportProjectId.mockResolvedValue("project-1");
  mocks.getProjectForOrganization.mockResolvedValue(null);
  mocks.getSharedReportByToken.mockResolvedValue(null);
  mocks.getReportHtml.mockResolvedValue("<html><head></head></html>");
  mocks.fetch.mockResolvedValue(new Response("%PDF-1.7"));
});

describe("GET /api/fork/reports/$id/pdf", () => {
  it("answers 404 without a session or token", async () => {
    const response = await handleReportPdfRequest("report-1", pdfRequest());
    expect(response.status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("answers 404 to a member of another organization", async () => {
    mocks.resolveUserContextFromHeaders.mockResolvedValue({
      organizationId: "org-2",
    });
    const response = await handleReportPdfRequest("report-1", pdfRequest());
    expect(response.status).toBe(404);
    expect(mocks.getProjectForOrganization).toHaveBeenCalledWith(
      "project-1",
      "org-2",
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("answers 404 to a share token for a different report", async () => {
    mocks.getSharedReportByToken.mockResolvedValue({
      id: "report-2",
      projectId: "project-1",
      archived: false,
    });
    const response = await handleReportPdfRequest(
      "report-1",
      pdfRequest(`?token=${TOKEN}`),
    );
    expect(response.status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("renders the PDF for a valid share token", async () => {
    mocks.getSharedReportByToken.mockResolvedValue({
      id: "report-1",
      projectId: "project-1",
      archived: false,
    });
    const response = await handleReportPdfRequest(
      "report-1",
      pdfRequest(`?token=${TOKEN}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(mocks.fetch).toHaveBeenCalledWith(
      "http://gotenberg:3000/forms/chromium/convert/html",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
