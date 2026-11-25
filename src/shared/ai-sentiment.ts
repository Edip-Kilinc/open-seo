// Fork (sentiment): see FORK.md.
export const AI_SENTIMENT_LABELS = ["positive", "neutral", "negative"] as const;
export type AiSentimentLabel = (typeof AI_SENTIMENT_LABELS)[number];

/** How one answer speaks about one brand it mentions. */
export interface AiSentiment {
  label: AiSentimentLabel;
  /** -1 (negative) to 1 (positive). */
  score: number;
  reason: string;
  /** Verbatim from the answer; empty when the model's quote was not. */
  quote: string;
}

// Rough OpenRouter USD to classify one answer: about 800 tokens in and a short
// JSON result out on a small model is 0.0005-0.001 $; the estimate takes the
// upper end and counts every answer, though only answers naming a brand are
// classified.
export const AI_SENTIMENT_USD_PER_ANSWER = 0.001;
