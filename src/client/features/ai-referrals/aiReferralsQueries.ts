import { queryOptions } from "@tanstack/react-query";
import type { Ga4AiReferralBreakdown } from "@/server/features/ga4/services/Ga4ReportDefinitions";
import { getAiReferralsReport } from "@/serverFunctions/aiReferrals";

// Fork (AI referrals). Kept chart-free: route loaders import it.
export const aiReferralsOptions = (
  projectId: string,
  breakdown: Ga4AiReferralBreakdown = "assistant",
) =>
  queryOptions({
    queryKey: ["aiReferrals", projectId, breakdown],
    queryFn: () => getAiReferralsReport({ data: { projectId, breakdown } }),
    staleTime: 10 * 60_000,
  });
