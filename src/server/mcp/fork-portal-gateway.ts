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

// First step for the portal: read tools only, plus "edit context" without
// removals. Writes and paid runs come in later PRs. The load check below fails
// if a listed tool is missing upstream or is not read-only.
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
  "research_ai_visibility_prompts",
  // Website
  "get_search_console_performance",
  "inspect_urls",
  "get_bing_performance",
  "get_bing_backlinks",
  "get_clarity_insights",
  "get_server_log_stats",
  "get_google_analytics_events",
  "get_google_analytics_key_events",
  "get_google_analytics_traffic_acquisition",
  "get_google_analytics_page_performance",
  "get_google_analytics_audience_breakdown",
  "get_google_analytics_measurement_health",
  // Rankings and local
  "get_rank_tracker",
  "get_rank_history",
  "estimate_rank_tracker_cost",
  "list_local_trackers",
  "get_local_tracker",
  // Research
  "list_saved_keywords",
  "get_suggested_keywords",
  // Audit
  "list_site_audits",
  "get_audit_summary",
  "get_audit_issues",
  "get_audit_pages",
  "get_audit_lighthouse",
  // Reports, alerts, context
  "list_reports",
  "get_report",
  "list_report_templates",
  "get_project_context",
  "update_project_context",
] as const;

// Not marked read-only, but allowed: update_project_context is the portal's
// "edit context" (removals are refused below), get_local_tracker closes a
// stuck check like the app does.
const ALLOWED_NON_READ_ONLY = [
  "update_project_context",
  "get_local_tracker",
] as const;

// Nothing is removed through the portal: deletes, removals and clearing a
// section to empty are refused before the tool runs.
const REMOVING_OPS = [
  "deleteCustomSection",
  "removeCompetitors",
  "removeKeyPages",
  "removeResearchLog",
];
export function removesProjectContext(args: unknown): boolean {
  if (typeof args !== "object" || args === null || !("updates" in args))
    return false;
  const { updates } = args;
  if (!Array.isArray(updates)) return false;
  return updates.some((op: unknown) => {
    if (typeof op !== "object" || op === null) return false;
    if (REMOVING_OPS.some((key) => key in op)) return true;
    const clears =
      ("section" in op || "customSection" in op) &&
      "content" in op &&
      typeof op.content === "string" &&
      op.content.trim() === "";
    return clears;
  });
}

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
    !tool.config.annotations?.readOnlyHint &&
    !(ALLOWED_NON_READ_ONLY as readonly string[]).includes(name)
  )
    throw new Error(`Portal tool ${name} is not read-only`);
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

    if (
      tool.name === "update_project_context" &&
      removesProjectContext(args.data)
    )
      return errorResponse(
        403,
        "removal_blocked",
        "The portal cannot remove or clear project context.",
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
