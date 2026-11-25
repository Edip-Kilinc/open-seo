import { beforeEach, describe, expect, it, vi } from "vitest";
import { reverse } from "remeda";
import { z } from "zod";
import { classifyRunSentiment } from "./sentimentStep";
import { customer } from "../services/aiVisibilityTestFixtures";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const generateText = vi.hoisted(() => vi.fn());
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("ai", () => ({
  generateText,
  Output: { object: (value: unknown) => value },
}));
vi.mock("@/server/lib/openrouter", () => ({
  buildChatAgentModel: vi.fn(),
  getOpenRouterAccess: () => ({ apiKey: "key" }),
}));
vi.mock("@/server/lib/chatAgent", () => ({
  requireOpenRouterCostUsd: async () => 0.001,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getWorkersEnv: async () => ({}),
  getOptionalEnvValue: async () => undefined,
  isHostedServerAuthMode: async () => false,
}));

const promptSchema = z.object({
  answers: z.array(
    z.object({
      answer: z.string(),
      items: z.array(z.object({ id: z.string() })),
    }),
  ),
});
type Rated = { id: string; label: string; quote: string };
/** The model's reply to one call: `rate` per item, in reverse order. */
function modelReplies(rate: (answer: string, id: string) => Rated) {
  generateText.mockImplementation(async ({ prompt }: { prompt: string }) => {
    const { answers } = promptSchema.parse(JSON.parse(prompt));
    const results = reverse(
      answers.flatMap(({ answer, items }) =>
        items.map(({ id }) => ({ score: 0, reason: "r", ...rate(answer, id) })),
      ),
    );
    return { output: { results }, response: { modelId: "test-model" } };
  });
}

/** One run whose answers each mention the own brand. Engine is an enum in
 * TypeScript only, so each answer gets its own engine text. */
async function seedRun(answers: string[]) {
  await testDb.client.executeMultiple(`
    INSERT INTO ai_trackers (id, project_id, created_at) VALUES ('tracker', 'project', '');
    INSERT INTO ai_prompts (id, tracker_id, topic, text, created_at) VALUES ('prompt', 'tracker', 'General', 'Q?', '');
    INSERT INTO ai_runs (id, tracker_id, project_id, trigger, status, location_code, language_code, created_at)
      VALUES ('run', 'tracker', 'project', 'manual', 'completed', 2840, 'en', '');
  `);
  for (const [index, answer] of answers.entries())
    await testDb.client.execute({
      sql: `INSERT INTO ai_observations (id, run_id, prompt_id, engine, branded, status, answer_markdown)
              VALUES (?, 'run', 'prompt', ?, 0, 'completed', ?);`,
      args: [`o${index}`, `engine-${index}`, answer],
    });
  for (const index of answers.keys())
    await testDb.client.execute({
      sql: `INSERT INTO ai_matches (id, observation_id, name, domain, own, mentioned, cited)
              VALUES (?, ?, 'OpenSEO', 'openseo.so', 1, 1, 0);`,
      args: [`match-${index}`, `o${index}`],
    });
}

async function stored() {
  const { rows } = await testDb.client.execute(
    "SELECT match_id, label, reason, quote FROM ai_match_sentiment ORDER BY match_id",
  );
  return rows.map((row) => ({ ...row }));
}

beforeEach(() => testDb.seedProject());

describe("classifyRunSentiment", () => {
  it("stores neutral 'Not verifiable' when the quote is not in the answer", async () => {
    await seedRun(["OpenSEO is fine."]);
    modelReplies((_, id) => ({
      id,
      label: "negative",
      quote: "OpenSEO is terrible.",
    }));

    await classifyRunSentiment("run", customer);

    expect(await stored()).toEqual([
      {
        match_id: "match-0",
        label: "neutral",
        reason: "Not verifiable",
        quote: "",
      },
    ]);
  });

  it("maps a reordered batch of 10 answers back to each answer's match", async () => {
    const answers = Array.from(
      { length: 10 },
      (_, index) => `OpenSEO answer ${index}.`,
    );
    await seedRun(answers);
    modelReplies((answer, id) => ({ id, label: "positive", quote: answer }));

    await classifyRunSentiment("run", customer);

    expect(generateText).toHaveBeenCalledOnce();
    expect(await stored()).toEqual(
      answers.map((answer, index) => ({
        match_id: `match-${index}`,
        label: "positive",
        reason: "r",
        quote: answer,
      })),
    );
  });
});
