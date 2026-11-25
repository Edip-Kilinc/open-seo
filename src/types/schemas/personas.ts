import { z } from "zod";

// Fork (personas).
export const PROMPT_INTENTS = [
  "awareness",
  "consideration",
  "comparison",
  "recommendation",
  "purchase",
  "brand",
] as const;
/** Buyer journey stages, in order. */
export const PROMPT_STAGES = [
  "problem",
  "solution",
  "comparison",
  "vendor",
  "brand",
] as const;
const PROMPT_SOURCES = ["manual", "research", "persona_generator"] as const;
export const PERSONA_LIMIT = 8;
export const PERSONA_PROMPT_LIMIT = 15;
/**
 * Upper bound per generator call: at most 3,000 output tokens plus the project
 * context on the low-effort OpenRouter model, measured at $0.01-0.02. Billing
 * charges the actual cost.
 */
export const PERSONA_GENERATION_MAX_COST_USD = 0.05;
const maxCostUsd = z
  .number()
  .positive()
  .max(100)
  .describe(
    `Spending ceiling for this call. The estimate is $${PERSONA_GENERATION_MAX_COST_USD} per call; the call is refused if that is higher.`,
  );

export type PromptIntent = (typeof PROMPT_INTENTS)[number];
export type PromptStage = (typeof PROMPT_STAGES)[number];

const projectScoped = z.object({ projectId: z.string().min(1) });
const personaFields = {
  name: z.string().trim().min(1).max(80),
  description: z
    .string()
    .trim()
    .max(2000)
    .default("")
    .describe("Who they are, their role, problems and objections."),
};

export const savePersonaSchema = projectScoped.extend({
  id: z
    .string()
    .min(1)
    .optional()
    .describe("Omit to create a persona; pass an ID to edit it."),
  ...personaFields,
});
export const deletePersonaSchema = projectScoped.extend({
  id: z.string().min(1),
});
export const projectPersonasSchema = projectScoped;

export const setPromptMetaSchema = projectScoped.extend({
  promptIds: z.array(z.string().min(1)).min(1).max(100),
  personaId: z
    .string()
    .min(1)
    .nullish()
    .describe("Omit to keep, null to clear."),
  intent: z.enum(PROMPT_INTENTS).nullish(),
  stage: z.enum(PROMPT_STAGES).nullish(),
  branded: z
    .boolean()
    .nullish()
    .describe("Null: detect from the prompt text and the project's brand."),
  source: z.enum(PROMPT_SOURCES).optional(),
  tagIds: z
    .array(z.string().min(1))
    .max(20)
    .optional()
    .describe("Replaces the prompts' tags together with tagNames."),
  tagNames: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .optional()
    .describe("Tag names; missing tags are created."),
});

export const suggestPersonasSchema = projectScoped.extend({ maxCostUsd });
export const personaPromptsSchema = projectScoped.extend({
  personaId: z.string().min(1),
  maxCostUsd,
});

/** Optional AI visibility result filters, spread into the upstream results schema. */
export const promptMetaFilterShape = {
  personaId: z
    .string()
    .min(1)
    .nullish()
    .describe("Only prompts of this persona."),
  intent: z.enum(PROMPT_INTENTS).nullish(),
  stage: z.enum(PROMPT_STAGES).nullish(),
  tagId: z.string().min(1).nullish().describe("Only prompts with this tag."),
};

// What the model is asked for.
export const suggestedPersonasSchema = z.object({
  personas: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(2000),
      }),
    )
    .min(1)
    .max(5),
});
export const suggestedPersonaPromptsSchema = z.object({
  prompts: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(500),
        intent: z.enum(PROMPT_INTENTS),
        stage: z.enum(PROMPT_STAGES),
      }),
    )
    .min(1)
    .max(PERSONA_PROMPT_LIMIT),
});

export type SavePersonaInput = z.infer<typeof savePersonaSchema>;
export type SetPromptMetaInput = z.infer<typeof setPromptMetaSchema>;
export type PromptMetaFilter = {
  [K in keyof typeof promptMetaFilterShape]?: z.infer<
    (typeof promptMetaFilterShape)[K]
  >;
};
