import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorkersOAuthMcpProps } from "@/server/mcp/context";
import { handlePortalToolRequest } from "@/server/mcp/fork-portal-gateway";

const mocks = vi.hoisted(() => ({
  authenticateMcpApiKey: vi.fn(),
  getProjectForOrganization: vi.fn(),
  getProjectContext: vi.fn(),
  applyContextUpdates: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: vi.fn(),
  DurableObject: class {
    readonly ctx = null;
  },
}));
vi.mock("@/server/mcp/api-key-auth", () => ({
  authenticateMcpApiKey: mocks.authenticateMcpApiKey,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getProjectForOrganization: mocks.getProjectForOrganization,
  },
}));
vi.mock(
  "@/server/features/project-context/services/ProjectContextService",
  () => ({
    ProjectContextService: {
      getProjectContext: mocks.getProjectContext,
      applyContextUpdates: mocks.applyContextUpdates,
      renderProjectContextMarkdown: () => "",
    },
  }),
);

const props = createWorkersOAuthMcpProps({
  userId: "user-1",
  userEmail: "person@example.com",
  organizationId: "org-1",
  role: "owner",
  baseUrl: "https://seo.example",
  scopes: ["mcp"],
  clientId: "api_key",
});

const call = (name: string, body: unknown = { projectId: "project-1" }) =>
  handlePortalToolRequest(
    new Request(`https://seo.example/api/fork/v1/tools/${name}`, {
      method: "POST",
      headers: { "x-api-key": "oseo_secret" },
      body: JSON.stringify(body),
    }),
    name,
    {},
  );

describe("portal gateway", () => {
  beforeEach(() => {
    mocks.authenticateMcpApiKey.mockResolvedValue(props);
    mocks.getProjectForOrganization.mockResolvedValue({ id: "project-1" });
    mocks.getProjectContext.mockResolvedValue({ sections: [], missingSections: [], customSections: [], competitors: [], keyPages: [], researchLog: [], reportTemplates: [] });
    mocks.applyContextUpdates.mockResolvedValue({ sections: [], missingSections: [], customSections: [], competitors: [], keyPages: [], researchLog: [], reportTemplates: [] });
  });

  it("returns the tool's structured result as JSON", async () => {
    const response = await call("get_project_context");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ competitors: [] });
    expect(mocks.getProjectForOrganization).toHaveBeenCalledWith(
      "org-1",
      "project-1",
    );
  });

  it("refuses tools outside the allowlist before checking the key", async () => {
    const response = await call("delete_site_audit");
    expect(response.status).toBe(404);
    expect(mocks.authenticateMcpApiKey).not.toHaveBeenCalled();
  });

  it("requires an API key", async () => {
    mocks.authenticateMcpApiKey.mockResolvedValue(null);
    expect((await call("get_project_context")).status).toBe(401);
  });

  it("answers 403 for a project of another organization", async () => {
    mocks.getProjectForOrganization.mockResolvedValue(null);
    const response = await call("get_project_context");
    expect(response.status).toBe(403);
    expect(mocks.getProjectContext).not.toHaveBeenCalled();
  });

  it("answers 400 when the arguments do not match the tool's input", async () => {
    const response = await call("get_project_context", {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "invalid_arguments",
    });
  });

  it.each([
    [{ deleteCustomSection: "launch-plan" }],
    [{ removeCompetitors: ["rival.example"] }],
    [{ removeKeyPages: ["https://acme.example/a"] }],
    [{ removeResearchLog: ["log-1"] }],
    [{ section: "current_goal", content: "  " }],
    [{ customSection: "launch-plan", content: "" }],
  ])("refuses removing project context: %j", async (op) => {
    const response = await call("update_project_context", {
      projectId: "project-1",
      updates: [{ brandName: "Acme" }, op],
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "removal_blocked" });
    expect(mocks.applyContextUpdates).not.toHaveBeenCalled();
  });

  it("lets the portal add and edit project context", async () => {
    const response = await call("update_project_context", {
      projectId: "project-1",
      updates: [
        { section: "current_goal", content: "More demo requests" },
        { addCompetitors: [{ domain: "rival.example" }] },
      ],
    });
    expect(response.status).toBe(200);
    expect(mocks.applyContextUpdates).toHaveBeenCalled();
  });
});
