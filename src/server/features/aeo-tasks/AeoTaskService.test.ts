import { beforeEach, describe, expect, it, vi } from "vitest";
import { aeoTasks, aiMatches, aiObservations } from "@/db/schema";
import { AiVisibilityRepository as repo } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { configuration } from "@/server/features/ai-visibility/services/aiVisibilityTestFixtures";
import { getAeoTaskTool } from "@/server/mcp/tools/fork-aeo-tasks";
import { makeToolContext } from "@/server/mcp/tools/tool-test-support";
import { AeoTaskService } from "./AeoTaskService";

const { testDb, authorize } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb(), authorize: vi.fn() };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance: vi.fn() },
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getProjectForOrganization: authorize },
}));

let promptId = "";
let trackerId = "";

/** A completed run in which the own brand is not named: a weak prompt. */
async function weakRun(id: string, createdAt: string) {
  await repo.createRun(
    {
      id,
      trackerId,
      projectId: "project",
      trigger: "scheduled",
      status: "completed",
      locationCode: 2840,
      languageCode: "en",
      createdAt,
    },
    [
      {
        id: `${id}-answer`,
        runId: id,
        promptId,
        engine: "chatgpt",
        branded: false,
      },
    ],
  );
  await testDb.db
    .update(aiObservations)
    .set({ status: "completed", answerMarkdown: "Try Rival." });
  await testDb.db.insert(aiMatches).values({
    id: `${id}-match`,
    observationId: `${id}-answer`,
    name: "OpenSEO",
    domain: "openseo.so",
    own: true,
    mentioned: false,
    cited: false,
  });
}

beforeEach(async () => {
  await testDb.seedProject();
  await testDb.client.execute(
    "INSERT INTO projects (id, organization_id, name, domain) VALUES ('other', 'organization', 'Other', 'other.com')",
  );
  const rows = configuration();
  await repo.saveConfiguration(rows);
  promptId = rows.prompts[0].id;
  trackerId = rows.tracker.id;
  authorize.mockResolvedValue({ id: "other" });
});

describe("AeoTaskService", () => {
  it("keeps one task when two runs show the same gap", async () => {
    await weakRun("run-1", "2026-11-01T00:00:00.000Z");
    await AeoTaskService.refreshProject("project", false);
    await weakRun("run-2", "2026-11-08T00:00:00.000Z");
    await AeoTaskService.refreshProject("project", false);

    const tasks = await testDb.db.select().from(aeoTasks);
    expect(tasks.map((t) => t.type)).toEqual(["weak_prompt"]);
  });

  it("does not reopen a dismissed topic", async () => {
    await weakRun("run-1", "2026-11-01T00:00:00.000Z");
    await AeoTaskService.refreshProject("project", false);
    const [task] = await testDb.db.select().from(aeoTasks);
    await AeoTaskService.setStatus("project", task.id, "dismissed");
    await AeoTaskService.refreshProject("project", false);

    const tasks = await testDb.db.select().from(aeoTasks);
    expect(tasks.map((t) => t.status)).toEqual(["dismissed"]);
  });

  it("get_aeo_task does not find another project's task", async () => {
    await weakRun("run-1", "2026-11-01T00:00:00.000Z");
    await AeoTaskService.refreshProject("project", false);
    const [task] = await testDb.db.select().from(aeoTasks);

    await expect(
      getAeoTaskTool.handler(
        { projectId: "other", id: task.id },
        makeToolContext({ organizationId: "organization" }),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
