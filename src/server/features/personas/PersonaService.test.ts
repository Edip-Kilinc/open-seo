import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiVisibilityRepository } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { saveTracker } from "@/server/features/ai-visibility/services/aiVisibilitySetup";
import { configuration } from "@/server/features/ai-visibility/services/aiVisibilityTestFixtures";
import { PersonaService } from "./PersonaService";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));

const projectId = "project";

async function promptIds() {
  const config = await AiVisibilityRepository.getConfiguration(projectId);
  return config!.prompts.filter((p) => !p.archived).map((p) => p.id);
}

beforeEach(async () => {
  await testDb.seedProject();
  await testDb.client.execute(
    "INSERT INTO projects (id, organization_id, name, domain) VALUES ('other', 'organization', 'Other', 'other.example')",
  );
  await AiVisibilityRepository.saveConfiguration(
    configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Which SEO tools?" }],
    }),
  );
});

describe("personas", () => {
  it("keeps persona, stage and tags when an edit re-creates the prompt", async () => {
    const persona = await PersonaService.savePersona({
      projectId,
      name: "Agency owner",
      description: "",
    });
    const [id] = await promptIds();
    await PersonaService.setPromptMeta({
      projectId,
      promptIds: [id],
      personaId: persona.id,
      stage: "comparison",
      tagNames: ["Pricing"],
    });
    await saveTracker({
      projectId,
      prompts: [{ id, text: "Which SEO tools are best?" }],
    });
    const [newId] = await promptIds();
    expect(newId).not.toBe(id);
    const { prompts, tags } = await PersonaService.getPromptMeta(projectId);
    expect(prompts[newId]).toMatchObject({
      personaId: persona.id,
      stage: "comparison",
      tagIds: [tags[0].id],
    });
  });

  it("rejects a persona or tag from another project", async () => {
    const foreign = await PersonaService.savePersona({
      projectId: "other",
      name: "Buyer",
      description: "",
    });
    await testDb.client.execute(
      "INSERT INTO ai_prompt_tags (id, project_id, name, normalized_name) VALUES ('foreign-tag', 'other', 'Other', 'other')",
    );
    const [id] = await promptIds();
    await expect(
      PersonaService.setPromptMeta({
        projectId,
        promptIds: [id],
        personaId: foreign.id,
      }),
    ).rejects.toThrow("persona is not in the project");
    await expect(
      PersonaService.setPromptMeta({
        projectId,
        promptIds: [id],
        tagIds: ["foreign-tag"],
      }),
    ).rejects.toThrow("tag ID is not in the project");
  });

  it("finds buyer stages without prompts", async () => {
    const [id] = await promptIds();
    await PersonaService.setPromptMeta({
      projectId,
      promptIds: [id],
      stage: "problem",
    });
    const coverage = await PersonaService.getCoverage(projectId);
    expect(coverage.stagesWithoutPrompts).toEqual([
      "solution",
      "comparison",
      "vendor",
      "brand",
    ]);
  });

  it("refuses a generator call whose estimate exceeds maxCostUsd, before any spend", async () => {
    const customer = {
      organizationId: "organization",
      userId: "user",
      userEmail: "u@example.com",
    };
    await expect(
      PersonaService.suggestPersonas(projectId, 0.01, customer),
    ).rejects.toThrow("more than the approved maximum");
  });
});
