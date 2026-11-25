// Fork: Prompt Research outside US English (docs/maintainers/specs/fork-prompt-research-markets.md).
// LLM Mentions has ChatGPT prompt data only in US English, so other markets
// read Google's "People also ask" questions for the tracker's market instead.
import { z } from "zod";
import { serpKeywordCostMultiplier } from "@/shared/rank-tracking";
import { dataforseoPost } from "@/server/lib/dataforseo/core";
import {
  assertOk,
  buildTaskBilling,
  type DataforseoApiResponse,
} from "@/server/lib/dataforseo/envelope";

/** Expands each question once more, so one read returns about 8-12 questions. */
const PAA_CLICK_DEPTH = 2;
// Live organic page plus PAA clicks (dataforseo.com/pricing/serp/google-organic-serp-api).
// Upper bound: clicks are refunded when Google shows fewer questions.
const LIVE_PAGE_USD = 0.002;
const PAA_CLICK_USD = 0.00015;
const MAX_PAA_CLICKS = 20;
const SERP_QUESTIONS_MAX_USD = LIVE_PAGE_USD + MAX_PAA_CLICKS * PAA_CLICK_USD;

/** Upper bound for one read; Google bills 5x for search operators. */
export function serpQuestionsUsd(input: { keyword: string }) {
  return SERP_QUESTIONS_MAX_USD * serpKeywordCostMultiplier(input.keyword);
}

const expandedSchema = z
  .object({
    url: z.string().nullable().optional(),
    domain: z.string().nullable().optional(),
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  })
  .passthrough();
const itemSchema = z
  .object({
    type: z.string(),
    items: z
      .array(
        z
          .object({
            type: z.string().optional(),
            title: z.string().nullable().optional(),
            expanded_element: z.array(expandedSchema).nullable().optional(),
          })
          .passthrough(),
      )
      .nullable()
      .optional(),
  })
  .passthrough();
const resultSchema = z
  .object({ items: z.array(itemSchema).nullable().optional() })
  .passthrough();

export interface SerpQuestion {
  question: string;
  answer: string;
  /** Order on the page; earlier questions rank higher. */
  position: number;
  sources: { domain: string; url: string; title: string | null }[];
}

export async function fetchSerpQuestions(input: {
  keyword: string;
  locationCode: number;
  languageCode: string;
}): Promise<DataforseoApiResponse<SerpQuestion[]>> {
  const response = await dataforseoPost(
    "/v3/serp/google/organic/live/advanced",
    [
      {
        keyword: input.keyword,
        location_code: input.locationCode,
        language_code: input.languageCode,
        device: "desktop",
        os: "windows",
        depth: 10,
        people_also_ask_click_depth: PAA_CLICK_DEPTH,
      },
    ],
  );
  const task = assertOk(response, { treatNoResultsAsEmpty: true });
  const results = z.array(resultSchema).safeParse(task.result ?? []);
  const items = results.success
    ? results.data.flatMap((result) => result.items ?? [])
    : [];
  return { data: questionsFromItems(items), billing: buildTaskBilling(task) };
}

function questionsFromItems(items: z.infer<typeof itemSchema>[]) {
  const seen = new Set<string>();
  const questions: SerpQuestion[] = [];
  for (const block of items) {
    if (block.type !== "people_also_ask") continue;
    for (const element of block.items ?? []) {
      const question = element.title?.trim();
      if (!question || seen.has(question.toLowerCase())) continue;
      seen.add(question.toLowerCase());
      const expanded = element.expanded_element ?? [];
      questions.push({
        question,
        answer: expanded
          .map((e) => e.description ?? "")
          .join(" ")
          .trim(),
        position: questions.length + 1,
        sources: expanded.flatMap((e) =>
          e.url && e.domain
            ? [{ domain: e.domain, url: e.url, title: e.title ?? null }]
            : [],
        ),
      });
    }
  }
  return questions;
}
