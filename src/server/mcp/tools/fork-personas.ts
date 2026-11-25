import { z } from "zod";
import { PersonaService } from "@/server/features/personas/PersonaService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  PERSONA_GENERATION_MAX_COST_USD,
  personaPromptsSchema,
  savePersonaSchema,
  setPromptMetaSchema,
} from "@/types/schemas/personas";

// Fork (personas).
const output = z.looseObject({ ...optionalMetaOutputSchema });
const contextPath = (projectId: string) => `/p/${projectId}/context`;

const listInput = { projectId: projectIdSchema } as const;
export const listPersonasTool = {
  name: "list_personas",
  config: {
    title: "List personas",
    description:
      "List the project's buyer personas, AI prompt tags, each tracked prompt's persona, intent, buyer stage and tags, and a coverage check: personas without prompts, stages without prompts, and whether branded prompts exceed 30 %. Reads only; uses no credits.",
    inputSchema: listInput,
    outputSchema: output,
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listInput>>, context) => {
      const [meta, coverage] = await Promise.all([
        PersonaService.getPromptMeta(args.projectId),
        PersonaService.getCoverage(args.projectId),
      ]);
      return mcpResponse({
        text: [
          `${meta.personas.length} personas: ${meta.personas.map((p) => `${p.name} (${p.id})`).join(", ") || "none"}.`,
          `Stages without prompts: ${coverage.stagesWithoutPrompts.join(", ") || "none"}.`,
          `Personas without prompts: ${coverage.personasWithoutPrompts.map((p) => p.name).join(", ") || "none"}.`,
          `Branded share ${Math.round(coverage.brandedShare * 100)} %${coverage.brandedShareTooHigh ? " (above 30 %)" : ""}.`,
        ].join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          contextPath(args.projectId),
        ),
        structuredContent: { ...meta, coverage },
      });
    },
  ),
};

const saveInput = { ...savePersonaSchema.shape, projectId: projectIdSchema };
export const savePersonaTool = {
  name: "save_persona",
  config: {
    title: "Save persona",
    description:
      "Create a buyer persona (omit id) or edit one by id. Up to 8 per project. Uses no credits.",
    inputSchema: saveInput,
    outputSchema: output,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveInput>>, context) => {
      const persona = await PersonaService.savePersona(args);
      return mcpResponse({
        text: `Saved persona ${persona?.name} (${persona?.id}).`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          contextPath(args.projectId),
        ),
        structuredContent: { persona },
      });
    },
  ),
};

const generateInput = {
  projectId: projectIdSchema,
  personaId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Omit to suggest personas; pass a saved persona for its prompts.",
    ),
  maxCostUsd: personaPromptsSchema.shape.maxCostUsd,
} as const;
export const generatePersonaPromptsTool = {
  name: "generate_persona_prompts",
  config: {
    title: "Generate persona prompts",
    description: `Without personaId: suggest 3-5 buyer personas from the project context (refused at 8 saved personas). With personaId: suggest up to 15 AI prompts that persona would ask, each with intent and buyer stage. Costs credits for one model call, estimated at up to $${PERSONA_GENERATION_MAX_COST_USD}: show the user this estimate first and pass it as maxCostUsd; the call is refused when the estimate is higher. Nothing is saved: save personas with save_persona, prompts with save_ai_visibility_tracker, then set persona, intent and stage with tag_ai_prompts.`,
    inputSchema: generateInput,
    outputSchema: output,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof generateInput>>, context) => {
      const meta = buildProjectMeta(
        context,
        args.projectId,
        contextPath(args.projectId),
      );
      if (!args.personaId) {
        const result = await PersonaService.suggestPersonas(
          args.projectId,
          args.maxCostUsd,
          context.billing,
        );
        return mcpResponse({
          text: `Suggested ${result.personas.length} personas. Review, then save with save_persona.`,
          meta,
          structuredContent: result,
        });
      }
      const result = await PersonaService.suggestPersonaPrompts(
        args.projectId,
        args.personaId,
        args.maxCostUsd,
        context.billing,
      );
      return mcpResponse({
        text: `Suggested ${result.prompts.length} prompts. Review, then save with save_ai_visibility_tracker and tag_ai_prompts.`,
        meta,
        structuredContent: result,
      });
    },
  ),
};

const tagInput = { ...setPromptMetaSchema.shape, projectId: projectIdSchema };
export const tagAiPromptsTool = {
  name: "tag_ai_prompts",
  config: {
    title: "Tag AI prompts",
    description:
      "Set persona, intent, buyer stage, branded flag, source and tags on tracked AI prompts (IDs from get_ai_visibility_tracker). Omitted fields stay; null clears. tagIds and tagNames together replace the prompts' tags; missing tag names are created. Uses no credits.",
    inputSchema: tagInput,
    outputSchema: output,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof tagInput>>, context) => {
      const result = await PersonaService.setPromptMeta(args);
      return mcpResponse({
        text: `Updated ${args.promptIds.length} prompts.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/ai-visibility`,
        ),
        structuredContent: result,
      });
    },
  ),
};
