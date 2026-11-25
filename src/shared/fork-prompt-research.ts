// Fork: Prompt Research outside US English (docs/maintainers/specs/fork-prompt-research-markets.md).
import type { AiTracker } from "@/shared/ai-visibility";

/** LLM Mentions has ChatGPT prompt data only for US English (location 2840). */
export function usesGoogleQuestions(
  tracker: Pick<AiTracker, "locationCode" | "languageCode"> | null,
) {
  return (
    !!tracker &&
    (tracker.locationCode !== 2840 || tracker.languageCode !== "en")
  );
}
