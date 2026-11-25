import { groupBy, sortBy, sumBy, unique, uniqueBy } from "remeda";
import type { AeoPriorityBreakdown, AeoTaskType } from "@/shared/aeo-tasks";
import {
  impactOf,
  latest,
  mentionRate,
  norm,
  onDomain,
  percent,
  promptEvidence,
  type AeoAnswer,
  type AeoCandidate,
  type AeoSignals,
  type Draft,
  type Impact,
} from "./aeoTaskSignals";

export type { AeoAnswer, AeoCandidate, AeoSignals } from "./aeoTaskSignals";

// Fork (AEO tasks), stage 1: rules that turn this project's stored data into
// task candidates. No model calls, no I/O: the repository loads the signals.

const WEAK_RATE = 0.25;
const MIN_GAP_PROMPTS = 2;
const MIN_THIRD_PARTY_ANSWERS = 3;
const MIN_NEGATIVE_ANSWERS = 2;
const REFRESH_MIN_IMPRESSIONS = 500;
const MAX_PER_TYPE = 10;

// Editing an existing page is easier than a new page; digital PR is hardest.
const FEASIBILITY: Record<AeoTaskType, number> = {
  fact_error: 0.9,
  refresh_page: 0.9,
  weak_prompt: 0.8,
  citation_gap: 0.7,
  negative_sentiment: 0.6,
  missing_page: 0.5,
  third_party: 0.4,
};

/** Competitors cited in 2+ prompts of a topic where the own site is not. */
function citationGap(s: AeoSignals): Draft[] {
  return Object.entries(groupBy(latest(s), (a) => norm(a.topic))).flatMap(
    ([topic, answers]) => {
      const gaps = answers.filter(
        (a) => !a.ownCited && a.citedCompetitors.length > 0,
      );
      if (unique(gaps.map((a) => a.promptId)).length < MIN_GAP_PROMPTS)
        return [];
      const sources = uniqueBy(
        gaps.flatMap((a) =>
          a.sources.filter((src) =>
            a.citedCompetitors.some((d) => onDomain(src.domain, d)),
          ),
        ),
        (src) => src.url,
      ).slice(0, 10);
      return [
        {
          type: "citation_gap" as const,
          topicKey: `citation_gap:${topic}`,
          title: `Get cited for "${answers[0].topic}"`,
          rationale: `Competitors are cited in ${unique(gaps.map((a) => a.promptId)).length} prompts on this topic where your site is not.`,
          evidence: [
            ...promptEvidence(gaps),
            ...sources.map((src) => ({
              kind: "source" as const,
              refId: src.url,
              value: src.title ?? src.domain,
            })),
          ],
          impact: impactOf(gaps),
        },
      ];
    },
  );
}

/** Own mention rate below 25 % in the latest run, or lower than the run before. */
function weakPrompt(s: AeoSignals): Draft[] {
  return Object.values(groupBy(s.answers, (a) => a.promptId)).flatMap(
    (answers) => {
      const now = mentionRate(answers.filter((a) => a.run === 0));
      const before = mentionRate(answers.filter((a) => a.run === 1));
      if (now === null) return [];
      const falling = before !== null && now < before;
      if (now >= WEAK_RATE && !falling) return [];
      const current = answers.filter((a) => a.run === 0);
      return [
        {
          type: "weak_prompt" as const,
          topicKey: `weak_prompt:${norm(answers[0].promptText)}`,
          title: `Improve visibility for "${answers[0].promptText}"`,
          rationale:
            `Your brand is named in ${percent(now)} of answers` +
            (before === null ? "." : ` (previous run ${percent(before)}).`),
          evidence: [
            ...promptEvidence(current),
            ...current.map((a) => ({
              kind: "answer" as const,
              refId: a.observationId,
              value: `${a.engine}: ${a.ownMentioned ? "mentioned" : "not mentioned"}`,
            })),
          ],
          impact: impactOf(current),
        },
      ];
    },
  );
}

const matchesTopic = (text: string, topic: string) =>
  norm(text).includes(topic);

/** A prompt topic without a key page and without a GSC query with impressions. */
function missingPage(s: AeoSignals): Draft[] {
  const gsc = s.gsc;
  if (!gsc) return [];
  return Object.entries(groupBy(latest(s), (a) => norm(a.topic))).flatMap(
    ([topic, answers]) => {
      const covered =
        s.keyPages.some(
          (page) =>
            (page.topic &&
              (matchesTopic(page.topic, topic) ||
                topic.includes(norm(page.topic)))) ||
            matchesTopic(page.url.replaceAll("-", " "), topic),
        ) ||
        gsc.some(
          (row) => row.impressions > 0 && matchesTopic(row.query, topic),
        );
      if (covered) return [];
      const words = topic.split(" ").filter((word) => word.length >= 4);
      const nearest = sortBy(
        gsc.filter((row) => words.some((w) => norm(row.query).includes(w))),
        [(row) => row.impressions, "desc"],
      ).slice(0, 3);
      return [
        {
          type: "missing_page" as const,
          topicKey: `missing_page:${topic}`,
          title: `Create a page for "${answers[0].topic}"`,
          rationale: `No key page covers this topic and your site has no search impressions for it.`,
          evidence: [
            ...promptEvidence(answers),
            ...nearest.map((row) => ({
              kind: "gsc_query" as const,
              value: `${row.query} (${row.impressions} impressions)`,
            })),
          ],
          impact: impactOf(answers),
        },
      ];
    },
  );
}

/**
 * An own page cited in the previous run while the mention rate fell, or a
 * GSC page at position 4-15 with many impressions.
 */
function refreshPage(s: AeoSignals): Draft[] {
  const drafts: Draft[] = [];
  const byUrl = groupBy(
    s.answers.flatMap((a) =>
      a.sources
        .filter((src) => a.run === 1 && onDomain(src.domain, s.ownDomain))
        .map((src) => ({ url: src.url, promptId: a.promptId })),
    ),
    (row) => row.url,
  );
  for (const [url, rows] of Object.entries(byUrl)) {
    const promptIds = new Set(rows.map((row) => row.promptId));
    const answers = s.answers.filter((a) => promptIds.has(a.promptId));
    const now = mentionRate(answers.filter((a) => a.run === 0));
    const before = mentionRate(answers.filter((a) => a.run === 1));
    if (now === null || before === null || now >= before) continue;
    drafts.push({
      type: "refresh_page",
      topicKey: `refresh_page:${url}`,
      title: `Refresh ${url}`,
      rationale: `AI answers cited this page, but your mention rate on its prompts fell from ${percent(before)} to ${percent(now)}.`,
      evidence: [
        { kind: "gsc_page", refId: url, value: url },
        ...promptEvidence(answers),
      ],
      impact: impactOf(answers.filter((a) => a.run === 0)),
    });
  }
  const ranked = Object.entries(groupBy(s.gsc ?? [], (row) => row.page))
    .map(([page, rows]) => {
      const impressions = sumBy(rows, (row) => row.impressions);
      const position =
        sumBy(rows, (row) => row.position * row.impressions) /
        Math.max(1, impressions);
      return { page, impressions, position, rows };
    })
    .filter(
      (p) =>
        p.impressions >= REFRESH_MIN_IMPRESSIONS &&
        p.position >= 4 &&
        p.position <= 15,
    );
  const pages = sortBy(ranked, [(p) => p.impressions, "desc"]).slice(0, 5);
  for (const p of pages)
    drafts.push({
      type: "refresh_page",
      topicKey: `refresh_page:${p.page}`,
      title: `Refresh ${p.page}`,
      rationale: `This page ranks at position ${p.position.toFixed(1)} with ${p.impressions} impressions in Google; a stronger page is more likely to be cited.`,
      evidence: [
        {
          kind: "gsc_page",
          refId: p.page,
          value: `${p.page} (position ${p.position.toFixed(1)}, ${p.impressions} impressions)`,
        },
        ...sortBy(p.rows, [(row) => row.impressions, "desc"])
          .slice(0, 3)
          .map((row) => ({
            kind: "gsc_query" as const,
            value: `${row.query} (${row.impressions} impressions)`,
          })),
      ],
      impact: {
        promptIds: [],
        personaPrompts: 0,
        impressions: p.impressions,
        engines: 0,
      },
    });
  return drafts;
}

/**
 * Third-party domains (neither yours nor a competitor's) cited in 3+ answers
 * that do not name you.
 * shortcut: no directory/portal classification, any such domain counts; add a
 * domain-type list when the noise shows up.
 */
function thirdParty(s: AeoSignals): Draft[] {
  const rows = latest(s)
    .filter((a) => !a.ownMentioned)
    .flatMap((a) =>
      uniqueBy(a.sources, (src) => src.domain)
        .filter(
          (src) =>
            !onDomain(src.domain, s.ownDomain) &&
            !s.competitorDomains.some((d) => onDomain(src.domain, d)),
        )
        .map((src) => ({ domain: src.domain, answer: a })),
    );
  return Object.entries(groupBy(rows, (row) => row.domain))
    .filter(([, list]) => list.length >= MIN_THIRD_PARTY_ANSWERS)
    .map(([domain, list]) => {
      const answers = list.map((row) => row.answer);
      return {
        type: "third_party" as const,
        topicKey: `third_party:${domain}`,
        title: `Get listed on ${domain}`,
        rationale: `${domain} is cited in ${list.length} answers that do not name your brand.`,
        evidence: [
          { kind: "source" as const, refId: domain, value: domain },
          ...promptEvidence(answers),
        ],
        impact: impactOf(answers),
      };
    });
}

/** Open fact-check findings, one task per contradicted fact. */
function factError(s: AeoSignals): Draft[] {
  return Object.values(groupBy(s.openFactFindings, (f) => f.factId)).map(
    (findings) => ({
      type: "fact_error" as const,
      topicKey: `fact_error:${findings[0].factId}`,
      title: `Correct a wrong statement: ${findings[0].statement}`,
      rationale: `${findings.length} AI answers contradict this confirmed fact.`,
      evidence: [
        {
          kind: "fact" as const,
          refId: findings[0].factId,
          value: findings[0].statement,
        },
        ...findings.map((f) => ({
          kind: "answer" as const,
          refId: f.observationId,
          value: f.quote,
        })),
        ...uniqueBy(findings, (f) => f.promptId).map((f) => ({
          kind: "prompt" as const,
          refId: f.promptId,
          value: f.promptText,
        })),
      ],
      impact: {
        promptIds: unique(findings.map((f) => f.promptId)),
        personaPrompts: 0,
        impressions: 0,
        engines: unique(findings.map((f) => f.engine)).length,
      },
    }),
  );
}

/** 2+ answers on one topic that speak negatively about the own brand. */
function negativeSentiment(s: AeoSignals): Draft[] {
  const negative = s.answers.filter((a) => a.negativeQuote);
  return Object.entries(groupBy(negative, (a) => norm(a.topic)))
    .filter(([, answers]) => answers.length >= MIN_NEGATIVE_ANSWERS)
    .map(([topic, answers]) => ({
      type: "negative_sentiment" as const,
      topicKey: `negative_sentiment:${topic}`,
      title: `Answer the objections on "${answers[0].topic}"`,
      rationale: `${answers.length} AI answers on this topic speak negatively about your brand.`,
      evidence: [
        ...answers.map((a) => ({
          kind: "answer" as const,
          refId: a.observationId,
          value: a.negativeQuote ?? "",
        })),
        ...promptEvidence(answers),
      ],
      impact: impactOf(answers),
    }));
}

const RULES: Record<AeoTaskType, (s: AeoSignals) => Draft[]> = {
  citation_gap: citationGap,
  weak_prompt: weakPrompt,
  missing_page: missingPage,
  refresh_page: refreshPage,
  third_party: thirdParty,
  fact_error: factError,
  negative_sentiment: negativeSentiment,
};

/** Priority = impact (0-100) × feasibility; the parts add up to it. */
function prioritize(type: AeoTaskType, impact: Impact) {
  const raw = {
    prompts: Math.min(40, impact.promptIds.length * 10),
    personas: Math.min(15, impact.personaPrompts * 5),
    gsc: Math.min(25, Math.round(Math.log10(1 + impact.impressions) * 6)),
    engines: Math.min(20, impact.engines * 5),
  };
  const feasibility = FEASIBILITY[type];
  const parts = {
    prompts: Math.round(raw.prompts * feasibility),
    personas: Math.round(raw.personas * feasibility),
    gsc: Math.round(raw.gsc * feasibility),
    engines: Math.round(raw.engines * feasibility),
  };
  const breakdown: AeoPriorityBreakdown = { feasibility, impact: raw, parts };
  return {
    priority: parts.prompts + parts.personas + parts.gsc + parts.engines,
    breakdown,
  };
}

/** Runs every rule, merges candidates with the same topic key, adds priority. */
export function findCandidates(signals: AeoSignals): AeoCandidate[] {
  const drafts = Object.values(RULES).flatMap((rule) => rule(signals));
  const merged = Object.values(groupBy(drafts, (d) => d.topicKey)).map(
    (group): AeoCandidate => {
      const [first] = group;
      const impact: Impact = {
        promptIds: unique(group.flatMap((d) => d.impact.promptIds)),
        personaPrompts: Math.max(...group.map((d) => d.impact.personaPrompts)),
        impressions: Math.max(...group.map((d) => d.impact.impressions)),
        engines: Math.max(...group.map((d) => d.impact.engines)),
      };
      return {
        type: first.type,
        topicKey: first.topicKey,
        title: first.title,
        rationale: group.map((d) => d.rationale).join(" "),
        evidence: uniqueBy(
          group.flatMap((d) => d.evidence),
          (e) => `${e.kind}|${e.refId ?? ""}|${e.value ?? ""}`,
        ),
        ...prioritize(first.type, impact),
      };
    },
  );
  const kept = new Map<AeoTaskType, number>();
  return sortBy(merged, [(c) => c.priority, "desc"]).filter((c) => {
    kept.set(c.type, (kept.get(c.type) ?? 0) + 1);
    return (kept.get(c.type) ?? 0) <= MAX_PER_TYPE;
  });
}
