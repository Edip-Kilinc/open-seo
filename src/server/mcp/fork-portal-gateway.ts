// Fork (portal gateway): POST /api/fork/v1/tools/{name} runs one MCP tool for
// the Webwavers portal's BFF with the same org-bound API key as /mcp. See
// docs/maintainers/specs/fork-portal-gateway.md.
import { asAppError } from "@/server/lib/errors";
import type { ErrorCode } from "@/shared/error-codes";
import { authenticateMcpApiKey } from "@/server/mcp/api-key-auth";
import { createMcpToolContext } from "@/server/mcp/context";
import { instrumentMcpToolHandler } from "@/server/mcp/instrumentation";
import { objectSchema } from "@/server/mcp/output-schemas";
import {
  registerOpenSeoTools,
  type OpenSeoToolDefinition,
  type ToolSchema,
} from "@/server/mcp/server";

// What the portal's Sichtbarkeit pages read, plus the writes its actions need
// (save keywords, prompts, runs, facts, AEO status and drafts, alert rules,
// context, report schedules, personas). Paid calls keep their own maxCostUsd
// and credit checks. Nothing destructive except PLANNED_OVERWRITES: deletes
// stay in the app.
const PORTAL_TOOLS = [
  "list_projects",
  // Dashboard
  "get_dashboard",
  "get_search_opportunities",
  // AI visibility, prompt research and explorer
  "get_ai_visibility_tracker",
  "get_ai_visibility_results",
  "get_ai_visibility_trend",
  "get_ai_visibility_sources",
  "get_ai_visibility_answer",
  "get_ai_visibility_run",
  "estimate_ai_visibility_cost",
  "save_ai_visibility_tracker",
  "run_ai_visibility_check",
  "set_ai_visibility_schedule",
  "research_ai_visibility_prompts",
  "generate_ai_visibility_prompts",
  "explore_prompt",
  // Sentiment and personas
  "get_ai_sentiment_summary",
  "get_persona_coverage",
  "list_personas",
  "save_persona",
  "tag_ai_prompts",
  // Fact check and AEO
  "list_project_facts",
  "save_project_fact",
  "list_fact_findings",
  "list_aeo_tasks",
  "get_aeo_task",
  "update_aeo_task_status",
  "draft_aeo_task",
  // Website
  "get_search_console_performance",
  "inspect_urls",
  "get_bing_performance",
  "get_bing_backlinks",
  "get_clarity_insights",
  "get_server_log_stats",
  "get_google_analytics_events",
  "get_google_analytics_key_events",
  "get_google_analytics_ai_referrals",
  "get_google_analytics_traffic_acquisition",
  "get_google_analytics_page_performance",
  "get_google_analytics_audience_breakdown",
  "get_google_analytics_measurement_health",
  // Rankings and local
  "get_rank_tracker",
  "get_rank_history",
  "add_rank_tracking_keywords",
  "estimate_rank_tracker_cost",
  "run_rank_tracker",
  "list_local_trackers",
  "get_local_tracker",
  "get_business_profile",
  "get_business_reviews",
  // Research
  "list_saved_keywords",
  "save_keywords",
  "research_keywords",
  "get_suggested_keywords",
  "get_serp_results",
  "get_keyword_metrics",
  "get_domain_overview",
  "get_ranked_keywords",
  "get_backlinks_overview",
  "get_backlinks_profile",
  "find_serp_competitors",
  // Audit
  "run_site_audit",
  "list_site_audits",
  "get_audit_summary",
  "get_audit_status",
  "get_audit_issues",
  "get_audit_pages",
  "get_audit_lighthouse",
  // Reports, alerts, context
  "list_reports",
  "get_report",
  "list_report_templates",
  "list_report_schedules",
  "save_report_schedule",
  "list_alert_rules",
  "save_alert_rule",
  "list_alert_events",
  "get_project_context",
  "update_project_context",
  "get_brand_memory",
] as const;

// Marked destructive because they can overwrite (keyword tags in replace
// mode; context ops include removals), but the portal's "save keywords" and
// "edit context" actions are exactly these two.
const PLANNED_OVERWRITES = ["save_keywords", "update_project_context"] as const;

type PortalTool = OpenSeoToolDefinition<ToolSchema>;

const tools = new Map<string, PortalTool>();
registerOpenSeoTools((tool) => {
  if ((PORTAL_TOOLS as readonly string[]).includes(tool.name))
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the map only hands args back to the tool's own handler after its own inputSchema parsed them
    tools.set(tool.name, tool as unknown as PortalTool);
});
// Fail at load, so a renamed upstream tool or a destructive one breaks the
// tests instead of a portal page.
for (const name of PORTAL_TOOLS) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`Portal tool ${name} is not registered`);
  if (
    tool.config.annotations?.destructiveHint &&
    !(PLANNED_OVERWRITES as readonly string[]).includes(name)
  )
    throw new Error(`Portal tool ${name} is destructive`);
}

const STATUS: Partial<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  PAYMENT_REQUIRED: 402,
  PAYMENT_METHOD_REQUIRED: 402,
  PAYMENT_ACTION_REQUIRED: 402,
  INSUFFICIENT_CREDITS: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  AUDIT_ALREADY_RUNNING: 409,
  VALIDATION_ERROR: 400,
  UNKNOWN_LOCATION: 400,
  AUDIT_PAGE_LIMIT_EXCEEDED: 400,
  CRAWL_TARGET_BLOCKED: 400,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
};

const errorResponse = (status: number, error: string, description: string) =>
  Response.json({ error, error_description: description }, { status });

export async function handlePortalToolRequest(
  request: Request,
  name: string,
  env: unknown,
): Promise<Response> {
  const tool = tools.get(name);
  if (!tool)
    return errorResponse(404, "unknown_tool", `No portal tool named ${name}.`);

  try {
    const props = await authenticateMcpApiKey(request, env);
    if (props instanceof Response) return props;
    if (!props)
      return errorResponse(401, "invalid_api_key", "Send an oseo_ API key.");

    const body: unknown = await request.json().catch(() => undefined);
    const args = await objectSchema(tool.config.inputSchema).safeParseAsync(
      body ?? {},
    );
    if (!args.success)
      return errorResponse(
        400,
        "invalid_arguments",
        args.error.issues
          .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
          .join("; "),
      );

    const handler = instrumentMcpToolHandler(
      tool.name,
      objectSchema(tool.config.outputSchema),
      tool.handler,
    );
    const result = await handler(args.data, createMcpToolContext({}, props));
    const text = result.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n");
    if (result.isError) return errorResponse(422, "tool_error", text);
    return Response.json(result.structuredContent ?? { text });
  } catch (error) {
    const appError = asAppError(error);
    if (appError)
      return errorResponse(
        STATUS[appError.code] ?? 500,
        appError.code.toLowerCase(),
        appError.message,
      );
    console.error(`[portal-gateway] ${name} failed:`, error);
    return errorResponse(500, "internal_error", "The tool failed.");
  }
}
