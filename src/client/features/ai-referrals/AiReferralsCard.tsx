import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CardShell } from "@/client/components/CardShell";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import {
  cardMetaClass,
  cardTableClass,
  moreDetailsClass,
} from "@/client/features/dashboard/cardParts";
import { MetricsSkeleton } from "@/client/features/dashboard/DashboardMetrics";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { aiReferralsOptions } from "@/client/features/ai-referrals/aiReferralsQueries";
import type { getAiReferralsReport } from "@/serverFunctions/aiReferrals";

// Fork (AI referrals): dashboard card and the tables on the AI Referrals page.
export type AiReferralsReport = Awaited<
  ReturnType<typeof getAiReferralsReport>
>;

export const directTrafficNote =
  "Many AI clicks arrive without a referrer and show up as direct traffic, so these numbers are a lower bound.";

export function AiReferralsCard({ projectId }: { projectId: string }) {
  const query = useQuery(aiReferralsOptions(projectId));
  const report = query.data;
  if (report?.status === "error" && report.code === "ga4_not_connected") {
    return null; // the GA4 card already offers to connect
  }
  return (
    <CardShell
      title="AI referrals"
      titleInfo={<span className={cardMetaClass}>Last 28 days</span>}
      action={
        <Link
          to="/p/$projectId/ai-referrals"
          params={{ projectId }}
          className={moreDetailsClass}
        >
          More details
        </Link>
      }
    >
      <AiReferralsTable
        report={report}
        isError={query.isError}
        columns={["assistant"]}
        topRows={8}
      />
    </CardShell>
  );
}

export function AiReferralsTable({
  report,
  isError,
  columns,
  topRows,
}: {
  report: AiReferralsReport | undefined;
  isError: boolean;
  columns: ("assistant" | "landingPagePlusQueryString")[];
  topRows?: number;
}) {
  if (isError) {
    return (
      <p className="text-sm text-muted-foreground">
        Couldn&rsquo;t load AI referrals. Try again shortly.
      </p>
    );
  }
  if (!report) return <MetricsSkeleton />;
  if (report.status === "error") {
    return <p className="text-sm text-muted-foreground">{report.message}</p>;
  }
  if (report.rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No visits from AI assistants from {report.range.startDate} to{" "}
        {report.range.endDate}. {directTrafficNote}
      </p>
    );
  }
  const rows = topRows ? report.rows.slice(0, topRows) : report.rows;
  return (
    <Table className={cardTableClass}>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column}>
              {column === "assistant" ? "Assistant" : "Landing page"}
            </TableHead>
          ))}
          <TableHead className="text-right">Sessions</TableHead>
          <TableHead className="text-right">Engaged</TableHead>
          <TableHead className="text-right">Key events</TableHead>
          <TableHead className="text-right">Users</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const key = columns.map((c) => row[c]).join(" · ");
          return (
            <TableRow key={key}>
              {columns.map((column) => (
                <TableCell key={column} className="max-w-0 truncate">
                  {String(row[column] ?? "")}
                </TableCell>
              ))}
              {(
                [
                  "sessions",
                  "engagedSessions",
                  "keyEvents",
                  "totalUsers",
                ] as const
              ).map((metric) => (
                <TableCell key={metric} className="text-right">
                  {formatCount(Number(row[metric] ?? 0))}
                </TableCell>
              ))}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
