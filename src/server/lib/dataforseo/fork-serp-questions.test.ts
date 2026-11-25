import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

import { fetchSerpQuestions } from "@/server/lib/dataforseo/fork-serp-questions";

const paa = (title: string, url?: string) => ({
  type: "people_also_ask_element",
  title,
  expanded_element: url
    ? [{ url, domain: new URL(url).hostname, title: "T", description: "A." }]
    : [],
});

describe("fetchSerpQuestions", () => {
  it("asks for the market's PAA and returns each question once with its sources", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status_code: 20000,
        tasks: [
          {
            status_code: 20000,
            cost: 0.0026,
            path: ["v3", "serp", "google", "organic", "live", "advanced"],
            result: [
              {
                items: [
                  { type: "organic", url: "https://a.de/" },
                  {
                    type: "people_also_ask",
                    items: [
                      paa(
                        "Was kostet ein Steuerberater?",
                        "https://b.de/kosten",
                      ),
                      paa("Was kostet ein steuerberater?"),
                      paa("Wie finde ich einen Steuerberater?"),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchSerpQuestions({
      keyword: "steuerberater",
      locationCode: 2276,
      languageCode: "de",
    });

    const raw = fetchMock.mock.calls[0]?.[1]?.body;
    if (typeof raw !== "string") throw new Error("Expected a JSON body");
    const body: unknown = JSON.parse(raw);
    expect(body).toMatchObject([
      {
        location_code: 2276,
        language_code: "de",
        people_also_ask_click_depth: 2,
      },
    ]);
    expect(result.data).toEqual([
      {
        question: "Was kostet ein Steuerberater?",
        answer: "A.",
        position: 1,
        sources: [{ domain: "b.de", url: "https://b.de/kosten", title: "T" }],
      },
      {
        question: "Wie finde ich einen Steuerberater?",
        answer: "",
        position: 2,
        sources: [],
      },
    ]);
  });
});
