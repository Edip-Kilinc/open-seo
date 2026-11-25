import { z } from "zod";
import { FactCheckService } from "@/server/features/ai-visibility/fork/factCheck";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  FACT_CATEGORIES,
  FACT_FINDING_STATUSES,
  factInputSchema,
} from "@/shared/fact-check";

// Fork (fact check).
const factCheckPath = (projectId: string) =>
  `/p/${projectId}/ai-visibility/fact-check`;
const readOnly = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
} as const;

const listFactsInput = { projectId: projectIdSchema } as const;

export const listProjectFactsTool = {
  name: "list_project_facts",
  config: {
    title: "List project facts",
    description:
      "List the confirmed facts about the project's own brand (prices, hours, locations, services, company data, contact) that the AI visibility fact check compares AI answers against. Reads only; uses no credits.",
    inputSchema: listFactsInput,
    outputSchema: z.looseObject({
      facts: z.array(z.record(z.string(), z.unknown())),
      ...optionalMetaOutputSchema,
    }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listFactsInput>>, context) => {
      const facts = await FactCheckService.listFacts(args.projectId);
      return mcpResponse({
        text: facts.length
          ? facts
              .map((f) => `- [${f.category}] ${f.statement} (id ${f.id})`)
              .join("\n")
          : "No facts yet. Save facts with save_project_fact after the user confirms them.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          factCheckPath(args.projectId),
        ),
        structuredContent: { facts },
      });
    },
  ),
};

const saveFactInput = {
  projectId: projectIdSchema,
  id: z
    .string()
    .optional()
    .describe("A fact id from list_project_facts to edit it; omit to add one."),
  category: z.enum(FACT_CATEGORIES),
  statement: factInputSchema.shape.statement.describe(
    'One checkable sentence, e.g. "The first consultation is free."',
  ),
  sourceUrl: factInputSchema.shape.sourceUrl,
} as const;

export const saveProjectFactTool = {
  name: "save_project_fact",
  config: {
    title: "Save project fact",
    description:
      "Add or edit one fact about the project's own brand for the AI visibility fact check. Confirm the fact with the user before saving. Uses no credits.",
    inputSchema: saveFactInput,
    outputSchema: z.looseObject({
      fact: z.record(z.string(), z.unknown()),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveFactInput>>, context) => {
      const fact = await FactCheckService.saveFact(args);
      return mcpResponse({
        text: `Saved fact ${fact.id}: [${fact.category}] ${fact.statement}`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          factCheckPath(args.projectId),
        ),
        structuredContent: { fact },
      });
    },
  ),
};

const listFindingsInput = {
  projectId: projectIdSchema,
  status: z.enum(FACT_FINDING_STATUSES).optional().describe("Default: all."),
  limit: z.number().int().min(1).max(500).optional(),
} as const;

export const listFactFindingsTool = {
  name: "list_fact_findings",
  config: {
    title: "List fact findings",
    description:
      "List AI answers that contradict the project's facts, found by the AI visibility fact check: literal quote, the expected fact, engine, prompt, date and status (open, fixed, ignored). Reads only; uses no credits.",
    inputSchema: listFindingsInput,
    outputSchema: z.looseObject({
      findings: z.array(z.record(z.string(), z.unknown())),
      ...optionalMetaOutputSchema,
    }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listFindingsInput>>, context) => {
      const findings = await FactCheckService.listFindings(
        args.projectId,
        args.status,
        args.limit,
      );
      return mcpResponse({
        text: findings.length
          ? findings
              .map(
                (f) =>
                  `- [${f.status}] ${f.engine}, ${f.createdAt.slice(0, 10)}, prompt "${f.prompt}": "${f.quote}" but fact says "${f.expected}". ${f.explanation}`,
              )
              .join("\n")
          : "No fact findings.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          factCheckPath(args.projectId),
        ),
        structuredContent: { findings },
      });
    },
  ),
};
