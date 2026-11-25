import { AlertRepository } from "@/server/features/alerts/AlertRepository";
import { GscService } from "@/server/features/gsc/services/GscService";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import type { AlertKind } from "@/shared/fork-alerts";

// Fork (alerts): one evaluator per rule kind. Each reads data OpenSEO already
// stores (or the free GSC API) and returns what it found, keyed so the same
// condition is reported once, or null when nothing crossed the threshold.
type Finding = { dedupeKey: string; data: Record<string, unknown> };
type Evaluator = (
  projectId: string,
  threshold: number,
  now: Date,
) => Promise<Finding | null>;

const round = (value: number) => Math.round(value * 10) / 10;
const day = (date: Date, offsetDays: number) =>
  new Date(date.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);

const aiVisibilityDrop: Evaluator = async (projectId, threshold) => {
  const [latest, previous] = await AlertRepository.latestAiRuns(projectId);
  if (!latest || !previous) return null;
  const [now, before] = await Promise.all([
    AlertRepository.aiRunMentionRate(latest.id),
    AlertRepository.aiRunMentionRate(previous.id),
  ]);
  if (now === null || before === null || before - now < threshold) return null;
  return {
    dedupeKey: latest.id,
    data: {
      runId: latest.id,
      previousRunId: previous.id,
      mentionRate: round(now),
      previousMentionRate: round(before),
      dropPoints: round(before - now),
    },
  };
};

const competitorGain: Evaluator = async (projectId, threshold) => {
  const [latest, previous] = await AlertRepository.latestAiRuns(projectId);
  if (!latest || !previous) return null;
  const [nowRows, beforeRows] = await Promise.all([
    AlertRepository.aiRunCompetitorPrompts(latest.id),
    AlertRepository.aiRunCompetitorPrompts(previous.id),
  ]);
  const before = new Set(
    beforeRows.map((row) => `${row.domain} ${row.promptId}`),
  );
  const gained = new Map<string, number>();
  for (const row of nowRows) {
    if (before.has(`${row.domain} ${row.promptId}`)) continue;
    gained.set(row.domain, (gained.get(row.domain) ?? 0) + 1);
  }
  const competitors = [...gained]
    .filter(([, prompts]) => prompts >= threshold)
    .map(([domain, newPrompts]) => ({ domain, newPrompts }));
  if (competitors.length === 0) return null;
  return { dedupeKey: latest.id, data: { runId: latest.id, competitors } };
};

const rankDrop: Evaluator = async (projectId, threshold) => {
  const runs = await AlertRepository.latestRankRuns(projectId);
  if (!runs?.previousId) return null;
  const [nowRows, beforeRows] = await Promise.all([
    AlertRepository.rankPositions(runs.latestId),
    AlertRepository.rankPositions(runs.previousId),
  ]);
  const nowByKey = new Map(
    nowRows.map((row) => [`${row.keyword} ${row.device}`, row]),
  );
  const keywords = beforeRows.flatMap((row) => {
    const current = nowByKey.get(`${row.keyword} ${row.device}`);
    if (!current || row.position === null || row.position > threshold)
      return [];
    if (current.position !== null && current.position <= threshold) return [];
    return [
      {
        keyword: row.keyword,
        device: row.device,
        previousPosition: row.position,
        position: current.position,
      },
    ];
  });
  if (keywords.length === 0) return null;
  return { dedupeKey: runs.latestId, data: { runId: runs.latestId, keywords } };
};

const gscDrop: Evaluator = async (projectId, threshold, now) => {
  // GSC trails by ~3 days, so compare the two 7-day windows ending then.
  const endDate = day(now, -3);
  const result = await GscService.getPerformance({
    projectId,
    dimensions: ["date"],
    startDate: day(now, -16),
    endDate,
    rowLimit: 100,
  }).catch((error: unknown) => {
    if (error instanceof GscNotConnectedError) return null;
    throw error;
  });
  if (!result) return null;
  const split = day(now, -9);
  let clicks = 0;
  let previousClicks = 0;
  for (const row of result.rows) {
    const date = row.keys?.[0] ?? "";
    if (date > split) clicks += row.clicks;
    else previousClicks += row.clicks;
  }
  if (previousClicks === 0) return null;
  const dropPercent = ((previousClicks - clicks) / previousClicks) * 100;
  if (dropPercent < threshold) return null;
  return {
    dedupeKey: endDate,
    data: { endDate, clicks, previousClicks, dropPercent: round(dropPercent) },
  };
};

const aiCrawlerSpike: Evaluator = async (projectId, threshold) => {
  const [latest, ...before] = await AlertRepository.aiCrawlerHitsByDay(
    projectId,
    8,
  );
  if (!latest || before.length === 0) return null;
  const average =
    before.reduce((sum, row) => sum + Number(row.hits), 0) / before.length;
  const hits = Number(latest.hits);
  if (average <= 0 || hits < average * threshold) return null;
  return {
    dedupeKey: latest.date,
    data: { date: latest.date, hits, previousAverage: round(average) },
  };
};

export const ALERT_EVALUATORS: Record<AlertKind, Evaluator> = {
  ai_visibility_drop: aiVisibilityDrop,
  competitor_gain: competitorGain,
  rank_drop: rankDrop,
  gsc_drop: gscDrop,
  ai_crawler_spike: aiCrawlerSpike,
};
