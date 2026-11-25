import { z } from "zod";
import { AlertService } from "@/server/features/alerts/AlertService";
import { BrandMemoryService } from "@/server/features/brand-memory/BrandMemoryService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  ALERT_CADENCES,
  ALERT_KIND_INFO,
  ALERT_KINDS,
  BRAND_MEMORY_ORIGINS,
  BRAND_SECTION_SLUGS,
} from "@/shared/fork-alerts";

// Fork (alerts, brand memory). Webhooks are deliberately not exposed here, so
// no agent can redirect an organization's data to another URL.

const projectOnly = { projectId: projectIdSchema } as const;
const looseOutput = z.looseObject({ ...optionalMetaOutputSchema });
const readOnly = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
} as const;
const kindsHelp = ALERT_KINDS.map(
  (kind) =>
    `${kind}: ${ALERT_KIND_INFO[kind].threshold} (default ${ALERT_KIND_INFO[kind].defaultThreshold})`,
).join("; ");

export const listAlertRulesTool = {
  name: "list_alert_rules",
  config: {
    title: "List alert rules",
    description:
      "List the project's alert rules (kind, threshold, cadence, enabled). Alerts are sent to the organization's webhooks, which admins manage in the app. Uses no credits.",
    inputSchema: projectOnly,
    outputSchema: looseOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const rules = await AlertService.listRules(args.projectId);
    return mcpResponse({
      text:
        rules.length === 0
          ? "No alert rules yet."
          : rules
              .map(
                (rule) =>
                  `${rule.kind} · threshold ${rule.threshold} · ${rule.cadence} · ${rule.enabled ? "on" : "off"}`,
              )
              .join("\n"),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/settings/integrations#alerts`,
      ),
      structuredContent: { rules },
    });
  }),
};

const saveRuleInput = {
  projectId: projectIdSchema,
  kind: z.enum(ALERT_KINDS).describe(kindsHelp),
  threshold: z
    .number()
    .positive()
    .max(10_000)
    .optional()
    .describe("Omit for the kind's default."),
  cadence: z
    .enum(ALERT_CADENCES)
    .optional()
    .describe(
      "How often the rule is checked: instant (hourly), daily, weekly. Default daily.",
    ),
  enabled: z.boolean().optional().describe("Default true."),
} as const;

export const saveAlertRuleTool = {
  name: "save_alert_rule",
  config: {
    title: "Save alert rule",
    description:
      "Create or update the project's alert rule of one kind (one rule per kind). Rules check data OpenSEO already has and send matches as signed webhook events. Disable with enabled=false. Uses no credits.",
    inputSchema: saveRuleInput,
    outputSchema: looseOutput,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveRuleInput>>, context) => {
      const rule = await AlertService.saveRule({
        projectId: args.projectId,
        kind: args.kind,
        threshold:
          args.threshold ?? ALERT_KIND_INFO[args.kind].defaultThreshold,
        cadence: args.cadence ?? "daily",
        enabled: args.enabled ?? true,
      });
      return mcpResponse({
        text: `Saved ${rule.kind}: threshold ${rule.threshold}, ${rule.cadence}, ${rule.enabled ? "on" : "off"}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/settings/integrations#alerts`,
        ),
        structuredContent: { rule },
      });
    },
  ),
};

const listEventsInput = {
  projectId: projectIdSchema,
  limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
} as const;

export const listAlertEventsTool = {
  name: "list_alert_events",
  config: {
    title: "List alert events",
    description:
      "List the project's recent alert events and weekly digests, newest first, with what triggered them and whether the webhook delivery succeeded. Uses no credits.",
    inputSchema: listEventsInput,
    outputSchema: looseOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listEventsInput>>, context) => {
      const events = await AlertService.listEvents(args.projectId, args.limit);
      return mcpResponse({
        text:
          events.length === 0
            ? "No alert events yet."
            : events
                .map(
                  (event) =>
                    `${event.createdAt} · ${event.type} · ${event.deliveredAt ? "delivered" : `pending (${event.attempts} attempts)`} · ${JSON.stringify(event.data)}`,
                )
                .join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/settings/integrations#alerts`,
        ),
        structuredContent: { events },
      });
    },
  ),
};

export const getBrandMemoryTool = {
  name: "get_brand_memory",
  config: {
    title: "Get brand memory",
    description: `Read the project's brand memory in one call: the project-context sections ${BRAND_SECTION_SLUGS.map((slug) => `custom:${slug}`).join(", ")} (voice, rules for agents, visual style) and the notes a person accepted. Read this before writing or designing anything for the brand. Edit the sections with update_project_context (customSection slug); suggest new learnings with propose_brand_memory_note. Uses no credits.`,
    inputSchema: projectOnly,
    outputSchema: looseOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const memory = await BrandMemoryService.getBrandMemory(args.projectId);
    const lines = [
      ...memory.sections.map(
        (section) =>
          `## custom:${section.slug}\n${section.content ?? "(empty)"}`,
      ),
      "## Accepted notes",
      ...(memory.notes.length > 0
        ? memory.notes.map((note) => `- ${note.note}`)
        : ["(none)"]),
    ];
    return mcpResponse({
      text: lines.join("\n"),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/context`,
      ),
      structuredContent: memory,
    });
  }),
};

const proposeInput = {
  projectId: projectIdSchema,
  note: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .describe("One sentence the brand memory should keep."),
  origin: z
    .enum(BRAND_MEMORY_ORIGINS)
    .optional()
    .describe("user_correction, agent or review. Default agent."),
  sourceRef: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe("Where it came from, e.g. a rejected draft or a correction."),
} as const;

export const proposeBrandMemoryNoteTool = {
  name: "propose_brand_memory_note",
  config: {
    title: "Propose brand memory note",
    description:
      "Suggest a one-sentence note for the brand memory, e.g. after the user corrected a draft. It stays a proposal until a person accepts it on the project's Context page; only accepted notes appear in get_brand_memory. Uses no credits.",
    inputSchema: proposeInput,
    outputSchema: looseOutput,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof proposeInput>>, context) => {
      const result = await BrandMemoryService.proposeNote({
        projectId: args.projectId,
        note: args.note,
        origin: args.origin ?? "agent",
        sourceRef: args.sourceRef,
      });
      return mcpResponse({
        text: "Proposed. A person must accept it on the Context page before agents see it.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/context`,
        ),
        structuredContent: result,
      });
    },
  ),
};
