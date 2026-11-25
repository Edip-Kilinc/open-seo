import { z } from "zod";

// Fork (fact check). Shared by server functions, MCP tools and the UI.
export const FACT_CATEGORIES = [
  "pricing",
  "hours",
  "location",
  "service",
  "company",
  "contact",
  "other",
] as const;
export const FACT_FINDING_STATUSES = ["open", "fixed", "ignored"] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];
export type FactFindingStatus = (typeof FACT_FINDING_STATUSES)[number];

// Upper bound per checked answer (one small OpenRouter call), for the estimate.
export const FACT_CHECK_USD_PER_ANSWER = 0.002;

export const factFindingStatusSchema = z.enum(FACT_FINDING_STATUSES);

export const factInputSchema = z.object({
  category: z.enum(FACT_CATEGORIES),
  statement: z.string().trim().min(3).max(300),
  sourceUrl: z.url().max(2000).nullish(),
});

export const saveFactSchema = factInputSchema.extend({
  projectId: z.string().min(1),
  // Present to edit an existing fact of this project.
  id: z.string().min(1).optional(),
});
export type SaveFactInput = z.infer<typeof saveFactSchema>;
