// Fork (sentiment): see FORK.md.
import { cn } from "cn";
import { sort } from "remeda";
import type { AiObservationRow } from "@/shared/ai-visibility";
import type { AiSentiment, AiSentimentLabel } from "@/shared/ai-sentiment";
import { Skeleton } from "@/client/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";

const LABELS: { label: AiSentimentLabel; name: string; className: string }[] = [
  { label: "positive", name: "Positive", className: "bg-success" },
  { label: "neutral", name: "Neutral", className: "bg-muted-foreground/40" },
  { label: "negative", name: "Negative", className: "bg-destructive" },
];

/** Your brand's classified sentiment in each answer. */
function ownSentiments(rows: AiObservationRow[] | undefined): AiSentiment[] {
  return (rows ?? []).flatMap(
    (row) => row.brands.find((brand) => brand.own)?.sentiment ?? [],
  );
}

function Counts({ sentiments }: { sentiments: AiSentiment[] }) {
  return (
    <span className="flex items-center gap-2 text-xs tabular-nums">
      {LABELS.map(({ label, name, className }) => (
        <span key={label} className="flex items-center gap-1" title={name}>
          <span className={cn("size-2 rounded-full", className)} />
          {sentiments.filter((s) => s.label === label).length}
          <span className="sr-only">{name}</span>
        </span>
      ))}
    </span>
  );
}

/** Quotes behind the ratings, negative first. */
function Quotes({ sentiments }: { sentiments: AiSentiment[] }) {
  const quoted = sort(
    sentiments.filter((s) => s.quote),
    (a, b) => a.score - b.score,
  ).slice(0, 3);
  if (!quoted.length) return null;
  return (
    <ul className="flex flex-col gap-2">
      {quoted.map((s, index) => (
        <li key={index} className="text-xs">
          <span className="font-medium capitalize">{s.label}</span>: {s.reason}
          <blockquote className="mt-0.5 border-l-2 border-border pl-2 italic opacity-80">
            {s.quote}
          </blockquote>
        </li>
      ))}
    </ul>
  );
}

/** Table cell: positive, neutral and negative counts, quotes on hover. */
export function SentimentCell({
  rows,
  loading,
}: {
  rows: AiObservationRow[] | undefined;
  loading: boolean;
}) {
  if (loading) return <Skeleton className="h-4 w-16" />;
  const sentiments = ownSentiments(rows);
  if (!sentiments.length)
    return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <Tooltip>
      <TooltipTrigger delay={100} className="flex items-center">
        <Counts sentiments={sentiments} />
      </TooltipTrigger>
      <TooltipContent className="max-w-80">
        <Quotes sentiments={sentiments} />
      </TooltipContent>
    </Tooltip>
  );
}

/** Share of positive, neutral and negative answers about your brand. */
export function SentimentSummary({
  rows,
}: {
  rows: AiObservationRow[] | undefined;
}) {
  const sentiments = ownSentiments(rows);
  if (!sentiments.length) return null;
  return (
    <section
      aria-label="Sentiment"
      className="space-y-3 rounded-lg border border-border bg-card px-4 py-3"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-sm font-medium">Sentiment toward your brand</h2>
        <Counts sentiments={sentiments} />
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted">
        {LABELS.map(({ label, className }) => (
          <span
            key={label}
            className={className}
            style={{
              width: `${(100 * sentiments.filter((s) => s.label === label).length) / sentiments.length}%`,
            }}
          />
        ))}
      </div>
      <Quotes sentiments={sentiments} />
    </section>
  );
}
