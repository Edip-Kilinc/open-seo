import { z } from "zod";

// Fork (AEO tasks). Shared by server functions, MCP tools and the UI.
export const AEO_TASK_TYPES = [
  "citation_gap",
  "weak_prompt",
  "missing_page",
  "refresh_page",
  "third_party",
  "fact_error",
  "negative_sentiment",
] as const;
export const AEO_TASK_STATUSES = [
  "open",
  "in_progress",
  "done",
  "dismissed",
] as const;
export type AeoTaskType = (typeof AEO_TASK_TYPES)[number];
export type AeoTaskStatus = (typeof AEO_TASK_STATUSES)[number];

export const AEO_TASK_TYPE_LABELS: Record<AeoTaskType, string> = {
  citation_gap: "Citation gap",
  weak_prompt: "Weak prompt",
  missing_page: "Missing page",
  refresh_page: "Refresh page",
  third_party: "Third-party presence",
  fact_error: "Wrong fact",
  negative_sentiment: "Negative sentiment",
};

// Upper bounds per call, checked again on the server against maxCostUsd.
export const AEO_FORMULATE_MAX_COST_USD = 0.05;
export const AEO_DRAFT_MAX_COST_USD = 0.2;
// A done task shows its mention rate after this many days.
export const AEO_MEASURE_AFTER_DAYS = 28;

/** Stored in aeo_tasks.priority_breakdown; parts sum to the priority. */
export const aeoPriorityBreakdownSchema = z.object({
  feasibility: z.number(),
  impact: z.object({
    prompts: z.number(),
    personas: z.number(),
    gsc: z.number(),
    engines: z.number(),
  }),
  parts: z.object({
    prompts: z.number(),
    personas: z.number(),
    gsc: z.number(),
    engines: z.number(),
  }),
});
export type AeoPriorityBreakdown = z.infer<typeof aeoPriorityBreakdownSchema>;

export function aeoMaxCostSchema(estimate: number) {
  return z
    .number()
    .positive()
    .max(5)
    .describe(
      `Spending ceiling for this call. The estimate is up to $${estimate}; the call is refused if that is higher.`,
    );
}
