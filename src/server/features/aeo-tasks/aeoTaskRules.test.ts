import { describe, expect, it } from "vitest";
import type { AeoTaskType } from "@/shared/aeo-tasks";
import {
  findCandidates,
  type AeoAnswer,
  type AeoSignals,
} from "./aeoTaskRules";

function answer(overrides: Partial<AeoAnswer> = {}): AeoAnswer {
  return {
    observationId: "o1",
    run: 0,
    promptId: "p1",
    promptText: "best seo tool",
    topic: "SEO tools",
    engine: "chatgpt",
    personaId: null,
    ownMentioned: true,
    ownCited: true,
    citedCompetitors: [],
    sources: [],
    negativeQuote: null,
    ...overrides,
  };
}
function signals(overrides: Partial<AeoSignals> = {}): AeoSignals {
  return {
    ownDomain: "openseo.so",
    competitorDomains: ["rival.com"],
    answers: [],
    openFactFindings: [],
    keyPages: [],
    gsc: null,
    ...overrides,
  };
}
const gap = (promptId: string) =>
  answer({
    observationId: promptId,
    promptId,
    ownCited: false,
    citedCompetitors: ["rival.com"],
    sources: [{ url: "https://rival.com/a", domain: "rival.com", title: "A" }],
  });
const portal = (promptId: string, ownMentioned = false) =>
  answer({
    observationId: promptId,
    promptId,
    ownMentioned,
    sources: [{ url: "https://g2.com/x", domain: "g2.com", title: null }],
  });
const finding = {
  factId: "f1",
  statement: "Costs $49.",
  quote: "costs $99",
  observationId: "o1",
  promptId: "p1",
  promptText: "price?",
  engine: "chatgpt",
};
const ranking = (position: number) => ({
  query: "seo tool",
  page: "https://openseo.so/tools",
  impressions: 900,
  position,
});

const cases: {
  type: AeoTaskType;
  hit: AeoSignals;
  miss: AeoSignals;
}[] = [
  {
    type: "citation_gap",
    hit: signals({ answers: [gap("p1"), gap("p2")] }),
    miss: signals({ answers: [gap("p1"), answer({ promptId: "p2" })] }),
  },
  {
    type: "weak_prompt",
    hit: signals({ answers: [answer({ ownMentioned: false })] }),
    miss: signals({
      answers: [answer(), answer({ run: 1, observationId: "o0" })],
    }),
  },
  {
    type: "missing_page",
    hit: signals({ answers: [answer()], gsc: [] }),
    miss: signals({
      answers: [answer()],
      gsc: [],
      keyPages: [{ url: "https://openseo.so/x", topic: "SEO tools" }],
    }),
  },
  {
    type: "refresh_page",
    hit: signals({ gsc: [ranking(7)] }),
    miss: signals({ gsc: [ranking(2)] }),
  },
  {
    type: "third_party",
    hit: signals({ answers: [portal("p1"), portal("p2"), portal("p3")] }),
    miss: signals({
      answers: [portal("p1"), portal("p2"), portal("p3", true)],
    }),
  },
  {
    type: "fact_error",
    hit: signals({ openFactFindings: [finding] }),
    miss: signals(),
  },
  {
    type: "negative_sentiment",
    hit: signals({
      answers: [
        answer({ negativeQuote: "too pricey" }),
        answer({ observationId: "o2", negativeQuote: "slow" }),
      ],
    }),
    miss: signals({ answers: [answer({ negativeQuote: "too pricey" })] }),
  },
];

describe("findCandidates", () => {
  it.each(cases)(
    "$type triggers on its fixture only",
    ({ type, hit, miss }) => {
      const types = (s: AeoSignals) => findCandidates(s).map((c) => c.type);
      expect(types(hit)).toContain(type);
      expect(types(miss)).not.toContain(type);
    },
  );

  it("adds the breakdown parts up to the priority", () => {
    for (const { hit } of cases)
      for (const { priority, breakdown } of findCandidates(hit)) {
        const { prompts, personas, gsc, engines } = breakdown.parts;
        expect(prompts + personas + gsc + engines).toBe(priority);
        expect(priority).toBeGreaterThanOrEqual(0);
        expect(priority).toBeLessThanOrEqual(100);
      }
  });
});
