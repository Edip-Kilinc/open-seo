import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAiSentimentSummaryTool } from "./fork-portal";
import { makeToolContext } from "./tool-test-support";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
const getProjectForOrganization = vi.hoisted(() => vi.fn());
vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
  waitUntil: vi.fn(),
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getProjectForOrganization },
}));

// One answer per run: own brand rated `label`, a competitor rated positive.
async function seedAnswer(
  run: string,
  createdAt: string,
  topic: string,
  label: string,
  score: number,
) {
  await testDb.client.executeMultiple(`
    INSERT OR IGNORE INTO ai_trackers (id, project_id, created_at) VALUES ('tracker', 'project', '');
    INSERT OR IGNORE INTO ai_prompts (id, tracker_id, topic, text, created_at) VALUES ('p-${topic}', 'tracker', '${topic}', 'Q?', '');
    INSERT INTO ai_runs (id, tracker_id, project_id, trigger, status, location_code, language_code, created_at)
      VALUES ('${run}', 'tracker', 'project', 'manual', 'completed', 2840, 'de', '${createdAt}');
    INSERT INTO ai_observations (id, run_id, prompt_id, engine, branded, status)
      VALUES ('o-${run}', '${run}', 'p-${topic}', 'chatgpt', 0, 'completed');
    INSERT INTO ai_matches (id, observation_id, name, domain, own, mentioned, cited)
      VALUES ('own-${run}', 'o-${run}', 'OpenSEO', 'openseo.so', 1, 1, 0),
             ('rival-${run}', 'o-${run}', 'Rival', 'rival.example', 0, 1, 0);
    INSERT INTO ai_match_sentiment (match_id, project_id, label, score, reason, quote, model, created_at)
      VALUES ('own-${run}', 'project', '${label}', ${score}, 'r', '', 'm', ''),
             ('rival-${run}', 'project', 'positive', 1, 'r', '', 'm', '');
  `);
}

describe("get_ai_sentiment_summary", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T12:00:00Z"));
    getProjectForOrganization.mockResolvedValue({ id: "project" });
    await testDb.seedProject();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts own-brand ratings per topic and engine and per week", async () => {
    await seedAnswer("r1", "2026-11-24T08:00:00Z", "Pricing", "negative", -0.8);
    await seedAnswer("r2", "2026-11-17T08:00:00Z", "Pricing", "positive", 0.6);
    await seedAnswer("r3", "2026-11-24T09:00:00Z", "Tools", "neutral", 0);
    // Outside the 12-week window.
    await seedAnswer("r4", "2026-01-06T08:00:00Z", "Tools", "negative", -1);

    const result = await getAiSentimentSummaryTool.handler(
      { projectId: "project" },
      makeToolContext({ organizationId: "organization" }),
    );

    expect(result.structuredContent).toMatchObject({
      matrix: [
        {
          topic: "Pricing",
          engine: "chatgpt",
          positive: 1,
          negative: 1,
          rated: 2,
          averageScore: -0.1,
        },
        { topic: "Tools", engine: "chatgpt", neutral: 1, rated: 1 },
      ],
      trend: [
        { week: "2026-11-16", positive: 1, rated: 1 },
        { week: "2026-11-23", negative: 1, neutral: 1, rated: 2 },
      ],
    });
  });
});
