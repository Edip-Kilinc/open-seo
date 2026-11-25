import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { runAiReferralReport } from "@/server/features/ga4/fork/aiReferralReport";
import { Ga4ReportingService } from "@/server/features/ga4/services/Ga4ReportingService";
import { AppError } from "@/server/lib/errors";
import { Ga4ReportError } from "@/server/lib/ga4Errors";
import { requireProjectContext } from "@/serverFunctions/middleware";

// Fork (AI referrals): the dashboard card and the AI Referrals page.
const schema = z.object({
  projectId: z.string().min(1),
  breakdown: z.enum(["assistant", "page", "date"]).default("assistant"),
});

export const getAiReferralsReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(schema)
  .handler(async ({ data, context }) => {
    try {
      const [result, organic] = await Promise.all([
        runAiReferralReport({
          projectId: context.projectId,
          breakdown: data.breakdown,
        }),
        // Organic Search sessions and key events, for the conversion rate
        // comparison; only the assistant view shows it.
        data.breakdown === "assistant"
          ? Ga4ReportingService.runReport({
              projectId: context.projectId,
              kind: "traffic_acquisition",
              channel: "organic_search",
              limit: 1,
            })
          : null,
      ]);
      const organicRow = organic?.rows[0];
      return {
        status: "ok" as const,
        range: result.request.resolvedDateRange,
        rows: result.rows,
        organic: organicRow
          ? {
              sessions: Number(organicRow.sessions ?? 0),
              keyEvents: Number(organicRow.keyEvents ?? 0),
            }
          : null,
      };
    } catch (error) {
      if (error instanceof Ga4ReportError) {
        if (error.code === "ga4_quota_exhausted") {
          throw new AppError("RATE_LIMITED");
        }
        return {
          status: "error" as const,
          code: error.code,
          message: error.message,
        };
      }
      throw error;
    }
  });
