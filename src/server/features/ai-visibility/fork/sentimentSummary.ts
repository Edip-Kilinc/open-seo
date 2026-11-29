// Fork (portal gateway): the own brand's sentiment by topic and engine, and
// week by week. See docs/maintainers/specs/fork-portal-gateway.md.
import { and, count, eq, gte, sql } from "drizzle-orm";
import { sortBy } from "remeda";
import { db } from "@/db";
import {
  aiMatches,
  aiMatchSentiment,
  aiObservations,
  aiPrompts,
  aiRuns,
} from "@/db/schema";
import type { AiSentimentLabel } from "@/shared/ai-sentiment";

type Bucket = Record<AiSentimentLabel, number> & {
  rated: number;
  scoreSum: number;
};

const emptyBucket = (): Bucket => ({
  positive: 0,
  neutral: 0,
  negative: 0,
  rated: 0,
  scoreSum: 0,
});

function add(bucket: Bucket, label: AiSentimentLabel, n: number, sum: number) {
  bucket[label] += n;
  bucket.rated += n;
  bucket.scoreSum += sum;
}

function finish<T extends Bucket>({ scoreSum, ...bucket }: T) {
  return {
    ...bucket,
    averageScore: bucket.rated
      ? Number((scoreSum / bucket.rated).toFixed(2))
      : null,
  };
}

/** Monday (UTC) of the ISO week that contains `day` (YYYY-MM-DD). */
function weekOf(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export async function getSentimentSummary(projectId: string, weeks: number) {
  const since = new Date(Date.now() - weeks * 7 * 86400_000).toISOString();
  const day = sql<string>`substr(${aiRuns.createdAt}, 1, 10)`;
  // One row per topic, engine, day and label keeps the result small; weeks
  // are folded in code because week functions differ between SQLite and
  // Postgres.
  const rows = await db
    .select({
      topic: aiPrompts.topic,
      engine: aiObservations.engine,
      day,
      label: aiMatchSentiment.label,
      count: count(),
      scoreSum: sql<number | string>`sum(${aiMatchSentiment.score})`,
    })
    .from(aiMatchSentiment)
    .innerJoin(aiMatches, eq(aiMatches.id, aiMatchSentiment.matchId))
    .innerJoin(aiObservations, eq(aiObservations.id, aiMatches.observationId))
    .innerJoin(aiRuns, eq(aiRuns.id, aiObservations.runId))
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(
      and(
        eq(aiMatchSentiment.projectId, projectId),
        eq(aiRuns.projectId, projectId),
        eq(aiMatches.own, true),
        gte(aiRuns.createdAt, since),
      ),
    )
    .groupBy(
      aiPrompts.topic,
      aiObservations.engine,
      day,
      aiMatchSentiment.label,
    );

  const matrix = new Map<string, Bucket & { topic: string; engine: string }>();
  const trend = new Map<string, Bucket & { week: string }>();
  for (const row of rows) {
    // Postgres returns sum() as text.
    const n = Number(row.count);
    const sum = Number(row.scoreSum) || 0;
    const cellKey = `${row.topic}\u0000${row.engine}`;
    let cell = matrix.get(cellKey);
    if (!cell) {
      cell = { topic: row.topic, engine: row.engine, ...emptyBucket() };
      matrix.set(cellKey, cell);
    }
    add(cell, row.label, n, sum);
    const week = weekOf(row.day);
    let point = trend.get(week);
    if (!point) {
      point = { week, ...emptyBucket() };
      trend.set(week, point);
    }
    add(point, row.label, n, sum);
  }
  return {
    since: since.slice(0, 10),
    matrix: sortBy(
      [...matrix.values()].map(finish),
      (cell) => cell.topic,
      (cell) => cell.engine,
    ),
    trend: sortBy([...trend.values()].map(finish), (point) => point.week),
  };
}
