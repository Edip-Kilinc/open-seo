import { Ga4ReportingService } from "@/server/features/ga4/services/Ga4ReportingService";
import type { Ga4AiReferralBreakdown } from "@/server/features/ga4/services/Ga4ReportDefinitions";
import { groupAiReferralRows } from "./aiReferralSources";

// Fork (AI referrals): the GA4 report with rows grouped by assistant. Used by
// the AI Referrals page, its dashboard card and the MCP tool.
const ROW_LIMIT = 1_000;

export async function runAiReferralReport(input: {
  projectId: string;
  startDate?: string;
  endDate?: string;
  breakdown: Ga4AiReferralBreakdown;
}) {
  const result = await Ga4ReportingService.runReport({
    projectId: input.projectId,
    kind: "ai_referrals",
    aiReferralBreakdown: input.breakdown,
    channel: "all",
    startDate: input.startDate,
    endDate: input.endDate,
    limit: ROW_LIMIT,
  });
  const grouped = groupAiReferralRows(result.rows, result.request.dimensions);
  return {
    ...result,
    request: { ...result.request, dimensions: grouped.dimensions },
    rows: grouped.rows,
    rowCount: grouped.rows.length,
    totalRowCount: grouped.rows.length,
    pageInfo: { offset: 0, limit: ROW_LIMIT, hasMore: false, nextOffset: null },
    warnings: [
      ...result.warnings,
      ...(result.pageInfo.hasMore ? ["ai_referral_rows_truncated"] : []),
    ],
  };
}
