import { Line, LineChart } from "recharts";
import { sortBy } from "remeda";
import {
  ChartGrid,
  ChartXAxis,
  ChartYAxis,
} from "@/client/components/ChartAxes";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/client/components/ui/chart";
import type { AiReferralsReport } from "@/client/features/ai-referrals/AiReferralsCard";

// Fork (AI referrals): daily sessions of the five biggest assistants.
type Rows = Extract<AiReferralsReport, { status: "ok" }>["rows"];

const shortDate = (value: string) =>
  new Date(
    `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`,
  ).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function AiReferralsTrendChart({ rows }: { rows: Rows }) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const name = String(row.assistant);
    totals.set(name, (totals.get(name) ?? 0) + Number(row.sessions ?? 0));
  }
  const assistants = sortBy([...totals.entries()], [([, n]) => n, "desc"])
    .slice(0, 5)
    .map(([name]) => name);
  // Assistant names hold spaces and dots, so series keys are a0..a4.
  const config: ChartConfig = Object.fromEntries(
    assistants.map((name, index) => [`a${index}`, { label: name }]),
  );
  const byDate = new Map<string, Record<string, string | number>>();
  for (const row of rows) {
    const index = assistants.indexOf(String(row.assistant));
    if (index === -1) continue;
    const date = String(row.date);
    const point = byDate.get(date) ?? {
      date,
      ...Object.fromEntries(assistants.map((_, i) => [`a${i}`, 0])),
    };
    point[`a${index}`] = Number(row.sessions ?? 0);
    byDate.set(date, point);
  }
  const data = sortBy([...byDate.values()], (point) => String(point.date));
  return (
    <ChartContainer
      config={config}
      className="h-[240px]"
      aria-label="Daily sessions from AI assistants"
    >
      <LineChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
        <ChartGrid />
        <ChartXAxis dataKey="date" tickFormatter={shortDate} />
        <ChartYAxis allowDecimals={false} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(label) => shortDate(String(label))}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        {assistants.map((_, index) => (
          <Line
            key={index}
            type="monotone"
            dataKey={`a${index}`}
            stroke={`var(--color-a${index})`}
            strokeWidth={2}
            dot={data.length < 40}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
