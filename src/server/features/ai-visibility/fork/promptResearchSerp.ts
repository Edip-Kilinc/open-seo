// Fork: Prompt Research outside US English (docs/maintainers/specs/fork-prompt-research-markets.md).
import type { createDataforseoClient } from "@/server/lib/dataforseo";
import { usesGoogleQuestions } from "@/shared/fork-prompt-research";

/**
 * Google "People also ask" questions for markets LLM Mentions does not cover,
 * shaped like the cached LLM Mentions research. Returns null for US English,
 * which keeps the upstream source.
 */
export async function loadSerpResearch(
  client: ReturnType<typeof createDataforseoClient>,
  request: { topic: string; locationCode: number; languageCode: string },
) {
  if (!usesGoogleQuestions(request)) return null;
  const questions = await client.aiSearch.serpQuestions({
    keyword: request.topic,
    locationCode: request.locationCode,
    languageCode: request.languageCode,
  });
  // Page order stands in for AI search volume, which only orders prompts.
  return {
    prompts: questions.map(({ position, ...question }) => ({
      ...question,
      volume: -position,
    })),
  };
}
