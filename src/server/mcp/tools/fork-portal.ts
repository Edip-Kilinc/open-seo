// Fork (portal gateway): read tools over existing server functions that had
// no MCP tool. See docs/maintainers/specs/fork-portal-gateway.md.
import { z } from "zod";
import { getSentimentSummary } from "@/server/features/ai-visibility/fork/sentimentSummary";
import { AuditResultsService } from "@/server/features/audit/services/AuditResultsService";
import { AuditService } from "@/server/features/audit/services/AuditService";
import { DashboardService } from "@/server/features/dashboard/services/DashboardService";
import { DashboardSiteService } from "@/server/features/dashboard/services/DashboardSiteService";
import { LocalSeoService } from "@/server/features/local-seo/services/LocalSeoService";
import { PersonaService } from "@/server/features/personas/PersonaService";
import { AppError } from "@/server/lib/errors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

const readOnly = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
} as const;
const projectInput = { projectId: projectIdSchema } as const;
type ProjectArgs = z.infer<z.ZodObject<typeof projectInput>>;
const output = (shape: z.ZodRawShape) =>
  z.looseObject({ ...shape, ...optionalMetaOutputSchema });
// The dashboard's Search Console query list is the whole 28 days (up to
// 25,000 rows); the portal shows the top ones.
const DASHBOARD_KEYWORD_ROWS = 100;

export const getDashboardTool = {
  name: "get_dashboard",
  config: {
    title: "Get project dashboard",
    description:
      "The project dashboard in one call: the latest site audit with its top issues, the top Search Console queries of the last 28 days and the queries that are new this week against the 4 weeks before. Search Console parts say connected: false when it is not connected. Reads only; uses no credits.",
    inputSchema: projectInput,
    outputSchema: output({
      audit: looseObjectOutputSchema.nullable(),
      keywords: looseObjectOutputSchema,
      emergingQueries: looseObjectOutputSchema,
    }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(async (args: ProjectArgs, context) => {
    const { organizationId } = context.auth;
    const [overview, keywords, emergingQueries] = await Promise.all([
      DashboardService.getOverview({
        projectId: args.projectId,
        domain: context.project.domain,
      }),
      DashboardSiteService.getKeywords(args.projectId, organizationId),
      DashboardSiteService.getEmergingQueries(args.projectId, organizationId),
    ]);
    const topKeywords = {
      ...keywords,
      value: {
        ...keywords.value,
        rows: keywords.value.rows.slice(0, DASHBOARD_KEYWORD_ROWS),
      },
    };
    return mcpResponse({
      text: [
        overview.audit
          ? `Audit ${overview.audit.id}: ${overview.audit.status}, ${overview.audit.pagesCrawled} pages, top issues ${overview.audit.topIssues.map((i) => `${i.issueType} (${i.count})`).join(", ") || "none"}.`
          : "No site audit for the project's domain.",
        keywords.value.connected
          ? `Search Console: ${keywords.value.rows.length} queries in the last 28 days.`
          : "Search Console is not connected.",
        emergingQueries.value.connected
          ? `${emergingQueries.value.rows.length} new queries this week.`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
      meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
      structuredContent: {
        audit: overview.audit,
        keywords: topKeywords,
        emergingQueries,
      },
    });
  }),
};

const auditInput = {
  projectId: projectIdSchema,
  auditId: z
    .string()
    .min(1)
    .optional()
    .describe("Audit ID from list_site_audits. Defaults to the newest audit."),
} as const;

export const getAuditSummaryTool = {
  name: "get_audit_summary",
  config: {
    title: "Get site audit summary",
    description:
      "Summary of one site audit: issue counts per type and severity, page fetch outcomes, average response time and the Lighthouse averages. Omit auditId for the newest audit; list_site_audits lists all audits. Reads only; uses no credits.",
    inputSchema: auditInput,
    outputSchema: output({ summary: looseObjectOutputSchema }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof auditInput>>, context) => {
      const auditId =
        args.auditId ?? (await AuditService.getHistory(args.projectId))[0]?.id;
      if (!auditId)
        throw new AppError(
          "NOT_FOUND",
          "No audits exist for this project yet. Start one with run_site_audit.",
        );
      const summary = await AuditResultsService.getSummary(
        auditId,
        args.projectId,
      );
      return mcpResponse({
        text: `Audit ${auditId} (${summary.audit.startUrl}): ${summary.audit.status}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/audit`,
        ),
        structuredContent: { summary },
      });
    },
  ),
};

export const listLocalTrackersTool = {
  name: "list_local_trackers",
  config: {
    title: "List local rank trackers",
    description:
      "List the project's local (Google Maps) rank trackers: business, location, grid size and spacing. Read one with get_local_tracker. Reads only; uses no credits.",
    inputSchema: projectInput,
    outputSchema: output({ trackers: z.array(looseObjectOutputSchema) }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(async (args: ProjectArgs, context) => {
    const trackers = await LocalSeoService.listTrackers(args.projectId);
    return mcpResponse({
      text: trackers.length
        ? trackers
            .map(
              (t) =>
                `${t.id}  ${t.title}  ${t.gridSize}x${t.gridSize}, ${t.spacingKm} km`,
            )
            .join("\n")
        : "No local rank trackers in this project.",
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/local-seo`,
      ),
      structuredContent: { trackers },
    });
  }),
};

const localTrackerInput = {
  projectId: projectIdSchema,
  trackerId: z.string().min(1).describe("Tracker ID from list_local_trackers."),
} as const;

export const getLocalTrackerTool = {
  name: "get_local_tracker",
  config: {
    title: "Get local rank tracker",
    description:
      "One local rank tracker with its keywords, past checks, per-keyword scan summaries (found, top 3 share, average rank) and the credit estimate of the next check. A check whose run died is marked finished. Uses no credits; run new checks in the app.",
    inputSchema: localTrackerInput,
    outputSchema: output({ tracker: looseObjectOutputSchema }),
    // Not read-only: like get_audit_status, a dead check is closed on read.
    annotations: { ...readOnly, readOnlyHint: false },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof localTrackerInput>>, context) => {
      const tracker = await LocalSeoService.getTracker(
        args.projectId,
        args.trackerId,
      );
      return mcpResponse({
        text: `${tracker.tracker.title}: ${tracker.keywords.length} keywords, ${tracker.checks.length} checks.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/local-seo`,
        ),
        structuredContent: { tracker },
      });
    },
  ),
};

export const getPersonaCoverageTool = {
  name: "get_persona_coverage",
  config: {
    title: "Get persona coverage",
    description:
      "How well the tracked AI prompts cover the project's personas and buyer stages: personas and stages without prompts, and the share of prompts that name the own brand (flagged above 30 %). Reads only; uses no credits.",
    inputSchema: projectInput,
    outputSchema: output({ coverage: looseObjectOutputSchema }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(async (args: ProjectArgs, context) => {
    const coverage = await PersonaService.getCoverage(args.projectId);
    return mcpResponse({
      text: `${coverage.promptCount} prompts, ${coverage.personasWithoutPrompts.length} personas and ${coverage.stagesWithoutPrompts.length} stages without prompts, ${Math.round(coverage.brandedShare * 100)} % branded.`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/context`,
      ),
      structuredContent: { coverage },
    });
  }),
};

const sentimentInput = {
  projectId: projectIdSchema,
  weeks: z
    .number()
    .int()
    .min(1)
    .max(26)
    .optional()
    .describe("How many weeks back to read. Defaults to 12."),
} as const;

const sentimentBucket = {
  positive: z.number(),
  neutral: z.number(),
  negative: z.number(),
  rated: z.number(),
  averageScore: z.number().nullable(),
};

export const getAiSentimentSummaryTool = {
  name: "get_ai_sentiment_summary",
  config: {
    title: "Get AI sentiment summary",
    description:
      "How AI answers speak about the own brand: rated mentions per prompt topic and engine (positive, neutral, negative, average score -1 to 1) and the same counts per week (weeks start Monday, UTC). Only mentions rated by the sentiment step count. Reads only; uses no credits.",
    inputSchema: sentimentInput,
    outputSchema: output({
      since: z.string(),
      matrix: z.array(
        z.looseObject({
          topic: z.string(),
          engine: z.string(),
          ...sentimentBucket,
        }),
      ),
      trend: z.array(z.looseObject({ week: z.string(), ...sentimentBucket })),
    }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof sentimentInput>>, context) => {
      const summary = await getSentimentSummary(
        args.projectId,
        args.weeks ?? 12,
      );
      return mcpResponse({
        text: summary.matrix.length
          ? summary.matrix
              .map(
                (c) =>
                  `${c.topic} / ${c.engine}: +${c.positive} =${c.neutral} -${c.negative} (avg ${c.averageScore})`,
              )
              .join("\n")
          : `No rated mentions of the own brand since ${summary.since}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/ai-visibility`,
        ),
        structuredContent: summary,
      });
    },
  ),
};
