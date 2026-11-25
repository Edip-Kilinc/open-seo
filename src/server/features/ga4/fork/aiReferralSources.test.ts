import { describe, expect, it } from "vitest";
import { buildGa4ReportRequest } from "@/server/features/ga4/services/Ga4ReportDefinitions";
import {
  aiReferralSourceFilter,
  groupAiReferralRows,
} from "./aiReferralSources";

// Fork (AI referrals).
describe("AI referral report", () => {
  it("filters sessionSource on every host once, dots escaped", () => {
    const request = buildGa4ReportRequest({
      kind: "ai_referrals",
      startDate: "2026-11-01",
      endDate: "2026-11-14",
      channel: "all",
      limit: 100,
      offset: 0,
    });
    const filter = aiReferralSourceFilter();
    expect(request.dimensionFilter).toEqual(filter);
    expect(filter.filter.fieldName).toBe("sessionSource");
    const hosts = filter.filter.stringFilter.value
      .replace(/^\(\^\|\\\.\)\((.*)\)\$$/, "$1")
      .split("|");
    expect(hosts).toContain("chat\\.openai\\.com");
    expect(hosts).toHaveLength(14);
    expect(new Set(hosts).size).toBe(hosts.length);
    for (const host of hosts) expect(host).not.toMatch(/[^\\]\./);
    const regex = new RegExp(filter.filter.stringFilter.value);
    expect(regex.test("chat.deepseek.com")).toBe(true);
    expect(regex.test("chatgptxcom")).toBe(false);
    expect(regex.test("bayou.com")).toBe(false);
  });

  it("groups chatgpt.com and chat.openai.com under ChatGPT", () => {
    const grouped = groupAiReferralRows(
      [
        { sessionSource: "chatgpt.com", sessions: 5, keyEvents: 1 },
        { sessionSource: "chat.openai.com", sessions: 2, keyEvents: 0 },
        { sessionSource: "perplexity.ai", sessions: 1, keyEvents: 0 },
      ],
      ["sessionSource"],
    );
    expect(grouped.dimensions).toEqual(["assistant"]);
    expect(grouped.rows).toMatchObject([
      { assistant: "ChatGPT", sessions: 7, keyEvents: 1 },
      { assistant: "Perplexity", sessions: 1 },
    ]);
  });
});
