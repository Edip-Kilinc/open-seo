// Fork (alerts, brand memory). Shared by server, MCP and UI.

// To add a kind (e.g. negative_sentiment, fact_error): list it here with its
// default and description, and add its evaluator in alertEvaluators.ts.
export const ALERT_KINDS = [
  "ai_visibility_drop",
  "competitor_gain",
  "rank_drop",
  "gsc_drop",
  "ai_crawler_spike",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_KIND_INFO: Record<
  AlertKind,
  { label: string; threshold: string; defaultThreshold: number }
> = {
  ai_visibility_drop: {
    label: "AI visibility drop",
    threshold:
      "Mention rate falls by at least this many points vs. the previous AI visibility run",
    defaultThreshold: 10,
  },
  competitor_gain: {
    label: "Competitor gain",
    threshold:
      "A competitor is newly mentioned in at least this many prompts vs. the previous run",
    defaultThreshold: 3,
  },
  rank_drop: {
    label: "Rank drop",
    threshold:
      "A tracked keyword falls out of the top N (default 10) vs. the previous rank check",
    defaultThreshold: 10,
  },
  gsc_drop: {
    label: "Search Console clicks drop",
    threshold:
      "Clicks of the last 7 days fall by at least this many percent vs. the 7 days before",
    defaultThreshold: 20,
  },
  ai_crawler_spike: {
    label: "AI crawler spike",
    threshold:
      "AI crawler hits on the latest logged day reach this multiple of the previous 7-day average",
    defaultThreshold: 3,
  },
};

export const ALERT_CADENCES = ["instant", "daily", "weekly"] as const;
export type AlertCadence = (typeof ALERT_CADENCES)[number];

export const DIGEST_EVENT_TYPE = "digest.weekly";
export const WEBHOOK_EVENT_TYPES = [
  "alert.ai_visibility_drop",
  "alert.competitor_gain",
  "alert.rank_drop",
  "alert.gsc_drop",
  "alert.ai_crawler_spike",
  DIGEST_EVENT_TYPE,
] as const satisfies readonly (`alert.${AlertKind}` | "digest.weekly")[];

export const BRAND_MEMORY_ORIGINS = [
  "user_correction",
  "agent",
  "review",
] as const;

// Project-context custom sections that make up the brand memory. Hyphenated
// because the existing custom-section slug rule allows no underscores.
export const BRAND_SECTION_SLUGS = [
  "brand-voice",
  "brand-rules",
  "brand-visual",
] as const;
