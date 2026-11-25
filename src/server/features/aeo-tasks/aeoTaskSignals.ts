import { unique, uniqueBy } from "remeda";
import type { AeoPriorityBreakdown, AeoTaskType } from "@/shared/aeo-tasks";

// Fork (AEO tasks): the rules' input and output shapes and small helpers.

type EvidenceKind =
  | "prompt"
  | "answer"
  | "source"
  | "gsc_query"
  | "gsc_page"
  | "fact";
export type AeoEvidence = {
  kind: EvidenceKind;
  refId?: string;
  value?: string;
};

/** One completed answer of the latest (run 0) or previous (run 1) run. */
export type AeoAnswer = {
  observationId: string;
  run: 0 | 1;
  promptId: string;
  promptText: string;
  topic: string;
  engine: string;
  personaId: string | null;
  ownMentioned: boolean;
  ownCited: boolean;
  /** Domains of competitors the answer cites. */
  citedCompetitors: string[];
  sources: { url: string; domain: string; title: string | null }[];
  /** Quote when the answer speaks negatively about the own brand. */
  negativeQuote: string | null;
};

export type AeoSignals = {
  ownDomain: string;
  competitorDomains: string[];
  answers: AeoAnswer[];
  openFactFindings: {
    factId: string;
    statement: string;
    quote: string;
    observationId: string;
    promptId: string;
    promptText: string;
    engine: string;
  }[];
  keyPages: { url: string; topic: string | null }[];
  /** Null when GSC was not read (after a run) or is not connected. */
  gsc:
    | {
        query: string;
        page: string;
        impressions: number;
        position: number;
      }[]
    | null;
};

export type AeoCandidate = {
  type: AeoTaskType;
  topicKey: string;
  title: string;
  rationale: string;
  evidence: AeoEvidence[];
  priority: number;
  breakdown: AeoPriorityBreakdown;
};

export type Impact = {
  promptIds: string[];
  personaPrompts: number;
  impressions: number;
  engines: number;
};
export type Draft = Omit<AeoCandidate, "priority" | "breakdown"> & {
  impact: Impact;
};

export const norm = (text: string) =>
  text.trim().toLowerCase().replace(/\s+/g, " ");
export const percent = (rate: number) => `${Math.round(rate * 100)} %`;
export const onDomain = (domain: string, root: string) =>
  domain === root || domain.endsWith(`.${root}`);
export const latest = (s: AeoSignals) => s.answers.filter((a) => a.run === 0);

export function impactOf(answers: AeoAnswer[], impressions = 0): Impact {
  const prompts = uniqueBy(answers, (a) => a.promptId);
  return {
    promptIds: prompts.map((a) => a.promptId),
    personaPrompts: prompts.filter((a) => a.personaId).length,
    impressions,
    engines: unique(answers.map((a) => a.engine)).length,
  };
}

export function promptEvidence(answers: AeoAnswer[]): AeoEvidence[] {
  return uniqueBy(answers, (a) => a.promptId).map((a) => ({
    kind: "prompt",
    refId: a.promptId,
    value: a.promptText,
  }));
}

export function mentionRate(answers: AeoAnswer[]) {
  return answers.length
    ? answers.filter((a) => a.ownMentioned).length / answers.length
    : null;
}
