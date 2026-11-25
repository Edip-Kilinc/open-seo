import { sortBy } from "remeda";

// Fork (AI referrals): sessionSource hosts of AI assistants and their names.
// A host also matches its subdomains (deepseek.com covers chat.deepseek.com).
const AI_REFERRAL_SOURCES: Record<string, string> = {
  "chatgpt.com": "ChatGPT",
  "chat.openai.com": "ChatGPT",
  "perplexity.ai": "Perplexity",
  "gemini.google.com": "Gemini",
  "bard.google.com": "Gemini",
  "copilot.microsoft.com": "Copilot",
  "edgeservices.bing.com": "Copilot",
  "claude.ai": "Claude",
  "you.com": "You.com",
  "phind.com": "Phind",
  "meta.ai": "Meta AI",
  "grok.com": "Grok",
  "deepseek.com": "DeepSeek",
  "mistral.ai": "Mistral",
};

const hosts = Object.keys(AI_REFERRAL_SOURCES);

// GA4 dimension filter: the source is one of the hosts or a subdomain of one.
export function aiReferralSourceFilter() {
  const pattern = hosts.map((host) => host.replaceAll(".", "\\.")).join("|");
  return {
    filter: {
      fieldName: "sessionSource",
      stringFilter: {
        matchType: "PARTIAL_REGEXP",
        value: `(^|\\.)(${pattern})$`,
        caseSensitive: false,
      },
    },
  };
}

function aiAssistantName(source: string): string {
  const value = source.toLowerCase();
  const host = hosts.find((h) => value === h || value.endsWith(`.${h}`));
  return host ? AI_REFERRAL_SOURCES[host] : source;
}

type Row = Record<string, string | number | null>;
const METRICS = ["sessions", "engagedSessions", "keyEvents", "totalUsers"];

// Rows keyed by sessionSource become rows keyed by assistant, metrics summed.
// shortcut: totalUsers is summed across a assistant's hosts, so a user who came
// from two hosts of the same assistant counts twice; rare enough to ignore.
export function groupAiReferralRows(rows: Row[], dimensions: string[]) {
  const others = dimensions.filter((d) => d !== "sessionSource");
  const grouped = new Map<string, Row>();
  for (const row of rows) {
    const assistant = aiAssistantName(String(row.sessionSource ?? ""));
    const key = JSON.stringify([assistant, ...others.map((d) => row[d])]);
    const target = grouped.get(key) ?? {
      assistant,
      ...Object.fromEntries(others.map((d) => [d, row[d]])),
      ...Object.fromEntries(METRICS.map((m) => [m, 0])),
    };
    for (const metric of METRICS) {
      target[metric] = Number(target[metric]) + Number(row[metric] ?? 0);
    }
    grouped.set(key, target);
  }
  return {
    dimensions: ["assistant", ...others],
    rows: sortBy(
      [...grouped.values()],
      [(row) => Number(row.sessions), "desc"],
    ),
  };
}
