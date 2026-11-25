import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CardShell } from "@/client/components/CardShell";
import {
  AiReferralsTable,
  directTrafficNote,
  type AiReferralsReport,
} from "@/client/features/ai-referrals/AiReferralsCard";
import { AiReferralsTrendChart } from "@/client/features/ai-referrals/AiReferralsTrendChart";
import { aiReferralsOptions } from "@/client/features/ai-referrals/aiReferralsQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { pageHead } from "@/client/lib/pageHead";
import { queryClient } from "@/client/tanstack-db/queryClient";

// Fork (AI referrals).
export const Route = createFileRoute("/_app/p/$projectId/ai-referrals")({
  head: () => pageHead("AI Referrals"),
  loader: ({ params }) => {
    void queryClient.prefetchQuery(aiReferralsOptions(params.projectId));
  },
  component: AiReferralsRoute,
});

function conversionRate(keyEvents: number, sessions: number) {
  return sessions > 0 ? `${((keyEvents / sessions) * 100).toFixed(1)} %` : "—";
}

function Summary({ report }: { report: AiReferralsReport | undefined }) {
  if (report?.status !== "ok") return null;
  const sessions = report.rows.reduce((sum, r) => sum + Number(r.sessions), 0);
  const keyEvents = report.rows.reduce(
    (sum, r) => sum + Number(r.keyEvents),
    0,
  );
  const items = [
    ["AI sessions", formatCount(sessions)],
    ["AI conversion rate", conversionRate(keyEvents, sessions)],
    [
      "Organic Search conversion rate",
      report.organic
        ? conversionRate(report.organic.keyEvents, report.organic.sessions)
        : "—",
    ],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-lg border p-4">
          <div className="text-sm text-muted-foreground">{label}</div>
          <div className="mt-1 text-2xl font-semibold">{value}</div>
        </div>
      ))}
    </div>
  );
}

function AiReferralsRoute() {
  const { projectId } = Route.useParams();
  const byAssistant = useQuery(aiReferralsOptions(projectId, "assistant"));
  const byPage = useQuery(aiReferralsOptions(projectId, "page"));
  const byDate = useQuery(aiReferralsOptions(projectId, "date"));
  const report = byAssistant.data;
  const trend = byDate.data;
  return (
    <div className="px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold">AI Referrals</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {report?.status === "ok"
              ? `Visits from AI assistants (GA4 session source) · ${report.range.startDate} to ${report.range.endDate}`
              : "Visits from AI assistants (GA4 session source)."}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {directTrafficNote}
          </p>
        </div>
        <Summary report={report} />
        <CardShell title="Daily sessions by assistant">
          {trend?.status === "ok" && trend.rows.length > 0 ? (
            <AiReferralsTrendChart rows={trend.rows} />
          ) : (
            <AiReferralsTable
              report={trend}
              isError={byDate.isError}
              columns={["assistant"]}
            />
          )}
        </CardShell>
        <CardShell title="By assistant">
          <AiReferralsTable
            report={report}
            isError={byAssistant.isError}
            columns={["assistant"]}
          />
        </CardShell>
        <CardShell title="Top landing pages">
          <AiReferralsTable
            report={byPage.data}
            isError={byPage.isError}
            columns={["assistant", "landingPagePlusQueryString"]}
            topRows={50}
          />
        </CardShell>
      </div>
    </div>
  );
}
