import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiFactFindings, aiMatches, aiObservations } from "@/db/schema";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { configuration, customer } from "../services/aiVisibilityTestFixtures";
import { FactCheckService } from "./factCheck";
import { runFactCheckStep } from "./factCheckStep";

const { testDb, generateText, billResearchSpend } = await vi.hoisted(
  async () => {
    const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
    return {
      testDb: await createAiVisibilityTestDb(),
      generateText: vi.fn(),
      billResearchSpend: vi.fn(),
    };
  },
);
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("ai", () => ({
  generateText,
  Output: { object: (value: unknown) => value },
}));
vi.mock("@/server/lib/openrouter", () => ({
  buildChatAgentModel: vi.fn(),
  requireOpenRouterAccess: async () => ({ apiKey: "key" }),
}));
vi.mock("@/server/billing/researchSpend", () => ({
  withResearchAdmission: (_c: unknown, _r: string, work: () => unknown) =>
    work(),
  billResearchSpend,
}));

const ANSWER = "OpenSEO costs $99 per month and was founded in 2019.";

beforeEach(async () => {
  await testDb.seedProject();
  const rows = configuration({
    engines: ["chatgpt"],
    prompts: [{ text: "Best SEO tool?" }],
  });
  await repo.saveConfiguration(rows);
  await repo.createRun(
    {
      id: "run",
      trackerId: rows.tracker.id,
      projectId: "project",
      trigger: "scheduled",
      status: "completed",
      locationCode: 2840,
      languageCode: "en",
      createdAt: "2026-11-25T12:00:00.000Z",
    },
    [
      {
        id: "answer",
        runId: "run",
        promptId: rows.prompts[0].id,
        engine: "chatgpt",
        branded: false,
      },
    ],
  );
  await testDb.db
    .update(aiObservations)
    .set({ status: "completed", answerMarkdown: ANSWER });
  await testDb.db.insert(aiMatches).values({
    id: "match",
    observationId: "answer",
    name: "OpenSEO",
    domain: "openseo.so",
    own: true,
    mentioned: true,
    cited: false,
  });
  await FactCheckService.setEnabled("project", true);
  generateText.mockResolvedValue({ output: { contradictions: [] } });
});

describe("runFactCheckStep", () => {
  it("makes no model call and bills nothing without facts", async () => {
    expect(await runFactCheckStep("run", customer)).toEqual({
      checked: 0,
      findings: 0,
    });
    expect(generateText).not.toHaveBeenCalled();
    expect(billResearchSpend).not.toHaveBeenCalled();
  });

  it("drops invented fact ids and quotes not in the answer", async () => {
    const fact = await FactCheckService.saveFact({
      projectId: "project",
      category: "pricing",
      statement: "OpenSEO costs $49 per month.",
    });
    const founded = await FactCheckService.saveFact({
      projectId: "project",
      category: "company",
      statement: "OpenSEO was founded in 2015.",
    });
    generateText.mockResolvedValue({
      output: {
        contradictions: [
          { factId: fact.id, quote: "costs $99 per month", explanation: "x" },
          { factId: "invented", quote: "founded in 2019", explanation: "x" },
          { factId: founded.id, quote: "founded in 2018", explanation: "x" },
        ],
      },
    });

    await runFactCheckStep("run", customer);

    const stored = await testDb.db.select().from(aiFactFindings);
    expect(stored.map(({ factId, quote }) => ({ factId, quote }))).toEqual([
      { factId: fact.id, quote: "costs $99 per month" },
    ]);
  });
});
