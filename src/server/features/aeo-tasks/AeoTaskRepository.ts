import { and, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { groupBy } from "remeda";
import { db } from "@/db";
import {
  aeoTaskDrafts,
  aeoTaskEvidence,
  aeoTasks,
  aiFactFindings,
  aiMatches,
  aiMatchSentiment,
  aiObservations,
  aiPromptMeta,
  aiPrompts,
  aiRuns,
  aiSources,
  aiTrackers,
  projectFacts,
} from "@/db/schema";
import type { AeoTaskStatus, AeoTaskType } from "@/shared/aeo-tasks";
import type { AeoAnswer, AeoCandidate, AeoSignals } from "./aeoTaskRules";

// Fork (AEO tasks). Every query is scoped by a projectId the caller's auth
// already checked; tasks are always loaded by (id, project_id).

const OPEN_STATUSES: AeoTaskStatus[] = ["open", "in_progress"];

async function latestRunIds(projectId: string, limit: number) {
  const runs = await db
    .select({ id: aiRuns.id })
    .from(aiRuns)
    .where(
      and(
        eq(aiRuns.projectId, projectId),
        inArray(aiRuns.status, ["completed", "partial"]),
      ),
    )
    .orderBy(desc(aiRuns.createdAt))
    .limit(limit);
  return runs.map((run) => run.id);
}

/** Answers of the latest two runs plus open fact findings, for the rules. */
async function loadRunSignals(
  projectId: string,
): Promise<Pick<AeoSignals, "answers" | "openFactFindings">> {
  const runIds = await latestRunIds(projectId, 2);
  const openFactFindings = await db
    .select({
      factId: aiFactFindings.factId,
      statement: projectFacts.statement,
      quote: aiFactFindings.quote,
      observationId: aiFactFindings.observationId,
      promptId: aiPrompts.id,
      promptText: aiPrompts.text,
      engine: aiObservations.engine,
    })
    .from(aiFactFindings)
    .innerJoin(projectFacts, eq(projectFacts.id, aiFactFindings.factId))
    .innerJoin(
      aiObservations,
      eq(aiObservations.id, aiFactFindings.observationId),
    )
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(
      and(
        eq(aiFactFindings.projectId, projectId),
        eq(aiFactFindings.status, "open"),
      ),
    );
  if (!runIds.length) return { answers: [], openFactFindings };
  const inRuns = inArray(aiObservations.runId, runIds);
  const [observations, matches, sources] = await Promise.all([
    db
      .select({
        observationId: aiObservations.id,
        runId: aiObservations.runId,
        promptId: aiPrompts.id,
        promptText: aiPrompts.text,
        topic: aiPrompts.topic,
        engine: aiObservations.engine,
        personaId: aiPromptMeta.personaId,
      })
      .from(aiObservations)
      .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
      .leftJoin(aiPromptMeta, eq(aiPromptMeta.promptId, aiPrompts.id))
      .where(
        and(
          inRuns,
          eq(aiObservations.status, "completed"),
          isNotNull(aiObservations.answerMarkdown),
          eq(aiPrompts.archived, false),
        ),
      ),
    db
      .select({
        observationId: aiMatches.observationId,
        domain: aiMatches.domain,
        own: aiMatches.own,
        mentioned: aiMatches.mentioned,
        cited: aiMatches.cited,
        sentiment: aiMatchSentiment.label,
        quote: aiMatchSentiment.quote,
      })
      .from(aiMatches)
      .innerJoin(aiObservations, eq(aiObservations.id, aiMatches.observationId))
      .leftJoin(aiMatchSentiment, eq(aiMatchSentiment.matchId, aiMatches.id))
      .where(inRuns),
    db
      .select({
        observationId: aiSources.observationId,
        url: aiSources.url,
        domain: aiSources.domain,
        title: aiSources.title,
      })
      .from(aiSources)
      .innerJoin(aiObservations, eq(aiObservations.id, aiSources.observationId))
      .where(inRuns),
  ]);
  const matchesBy = groupBy(matches, (m) => m.observationId);
  const sourcesBy = groupBy(sources, (s) => s.observationId);
  const answers = observations.map((o): AeoAnswer => {
    const brands = matchesBy[o.observationId] ?? [];
    const own = brands.find((b) => b.own);
    return {
      observationId: o.observationId,
      run: o.runId === runIds[0] ? 0 : 1,
      promptId: o.promptId,
      promptText: o.promptText,
      topic: o.topic,
      engine: o.engine,
      personaId: o.personaId,
      ownMentioned: !!own?.mentioned,
      ownCited: !!own?.cited,
      citedCompetitors: brands
        .filter((b) => !b.own && b.cited)
        .map((b) => b.domain),
      sources: (sourcesBy[o.observationId] ?? []).map(
        ({ url, domain, title }) => ({ url, domain, title }),
      ),
      negativeQuote: own?.sentiment === "negative" ? own.quote : null,
    };
  });
  return { answers, openFactFindings };
}

/**
 * Inserts new candidates and refreshes open ones. Done and dismissed tasks are
 * left alone, so their topic is never opened again.
 */
async function upsertCandidates(projectId: string, candidates: AeoCandidate[]) {
  const existing = await db
    .select({
      id: aeoTasks.id,
      topicKey: aeoTasks.topicKey,
      status: aeoTasks.status,
      formulatedAt: aeoTasks.formulatedAt,
    })
    .from(aeoTasks)
    .where(eq(aeoTasks.projectId, projectId));
  const byTopic = new Map(existing.map((task) => [task.topicKey, task]));
  const now = new Date().toISOString();
  let created = 0;
  for (const candidate of candidates) {
    const task = byTopic.get(candidate.topicKey);
    if (task && !OPEN_STATUSES.includes(task.status)) continue;
    let taskId = task?.id;
    if (!taskId) {
      taskId = crypto.randomUUID();
      const inserted = await db
        .insert(aeoTasks)
        .values({
          id: taskId,
          projectId,
          type: candidate.type,
          topicKey: candidate.topicKey,
          title: candidate.title,
          rationale: candidate.rationale,
          priority: candidate.priority,
          priorityBreakdown: JSON.stringify(candidate.breakdown),
          createdAt: now,
          updatedAt: now,
        })
        // A concurrent refresh created it first.
        .onConflictDoNothing()
        .returning({ id: aeoTasks.id });
      if (!inserted.length) continue;
      created++;
    } else {
      await db
        .update(aeoTasks)
        .set({
          priority: candidate.priority,
          priorityBreakdown: JSON.stringify(candidate.breakdown),
          updatedAt: now,
          // Keep the weekly model wording once a task has it.
          ...(task?.formulatedAt
            ? {}
            : { title: candidate.title, rationale: candidate.rationale }),
        })
        .where(and(eq(aeoTasks.id, taskId), eq(aeoTasks.projectId, projectId)));
      await db
        .delete(aeoTaskEvidence)
        .where(eq(aeoTaskEvidence.taskId, taskId));
    }
    if (candidate.evidence.length)
      await db.insert(aeoTaskEvidence).values(
        candidate.evidence.map((e) => ({
          id: crypto.randomUUID(),
          taskId,
          projectId,
          kind: e.kind,
          refId: e.refId ?? null,
          value: e.value ?? null,
        })),
      );
  }
  return { candidates: candidates.length, created };
}

function listTasks(
  projectId: string,
  filter: { status?: AeoTaskStatus; type?: AeoTaskType } = {},
) {
  return db
    .select()
    .from(aeoTasks)
    .where(
      and(
        eq(aeoTasks.projectId, projectId),
        filter.status ? eq(aeoTasks.status, filter.status) : undefined,
        filter.type ? eq(aeoTasks.type, filter.type) : undefined,
      ),
    )
    .orderBy(desc(aeoTasks.priority), desc(aeoTasks.updatedAt));
}

async function getTask(projectId: string, id: string) {
  const [task] = await db
    .select()
    .from(aeoTasks)
    .where(and(eq(aeoTasks.id, id), eq(aeoTasks.projectId, projectId)))
    .limit(1);
  return task ?? null;
}

function listEvidence(projectId: string, taskId?: string) {
  return db
    .select()
    .from(aeoTaskEvidence)
    .where(
      and(
        eq(aeoTaskEvidence.projectId, projectId),
        taskId ? eq(aeoTaskEvidence.taskId, taskId) : undefined,
      ),
    );
}

function listDrafts(projectId: string, taskId?: string) {
  return db
    .select()
    .from(aeoTaskDrafts)
    .where(
      and(
        eq(aeoTaskDrafts.projectId, projectId),
        taskId ? eq(aeoTaskDrafts.taskId, taskId) : undefined,
      ),
    )
    .orderBy(desc(aeoTaskDrafts.createdAt));
}

/** Own mention rate on the task's prompts in the project's latest run. */
async function mentionRate(projectId: string, taskId: string) {
  const [runId] = await latestRunIds(projectId, 1);
  if (!runId) return null;
  const rows = await db
    .select({ mentioned: aiMatches.mentioned })
    .from(aeoTaskEvidence)
    .innerJoin(
      aiObservations,
      and(
        eq(aiObservations.promptId, aeoTaskEvidence.refId),
        eq(aiObservations.runId, runId),
        eq(aiObservations.status, "completed"),
        isNotNull(aiObservations.answerMarkdown),
      ),
    )
    .leftJoin(
      aiMatches,
      and(
        eq(aiMatches.observationId, aiObservations.id),
        eq(aiMatches.own, true),
      ),
    )
    .where(
      and(
        eq(aeoTaskEvidence.taskId, taskId),
        eq(aeoTaskEvidence.projectId, projectId),
        eq(aeoTaskEvidence.kind, "prompt"),
      ),
    );
  return rows.length
    ? rows.filter((row) => row.mentioned).length / rows.length
    : null;
}

async function setStatus(
  projectId: string,
  id: string,
  status: AeoTaskStatus,
  mentionRateBefore: number | null,
) {
  const now = new Date().toISOString();
  await db
    .update(aeoTasks)
    .set({
      status,
      updatedAt: now,
      doneAt: status === "done" ? now : null,
      mentionRateBefore: status === "done" ? mentionRateBefore : null,
      mentionRateAfter: null,
    })
    .where(and(eq(aeoTasks.id, id), eq(aeoTasks.projectId, projectId)));
}

/** Done tasks older than the cutoff that have no "after" rate yet. */
function listUnmeasured(projectId: string, doneBefore: string) {
  return db
    .select({ id: aeoTasks.id })
    .from(aeoTasks)
    .where(
      and(
        eq(aeoTasks.projectId, projectId),
        eq(aeoTasks.status, "done"),
        lte(aeoTasks.doneAt, doneBefore),
        isNull(aeoTasks.mentionRateAfter),
      ),
    );
}

async function setMentionRateAfter(
  projectId: string,
  id: string,
  rate: number,
) {
  await db
    .update(aeoTasks)
    .set({ mentionRateAfter: rate })
    .where(and(eq(aeoTasks.id, id), eq(aeoTasks.projectId, projectId)));
}

async function saveFormulation(
  projectId: string,
  id: string,
  text: { title: string; rationale: string; steps: string[] },
) {
  const now = new Date().toISOString();
  await db
    .update(aeoTasks)
    .set({
      title: text.title,
      rationale: text.rationale,
      steps: text.steps.join("\n"),
      formulatedAt: now,
      updatedAt: now,
    })
    .where(and(eq(aeoTasks.id, id), eq(aeoTasks.projectId, projectId)));
}

async function insertDraft(row: typeof aeoTaskDrafts.$inferInsert) {
  const [draft] = await db.insert(aeoTaskDrafts).values(row).returning();
  return draft;
}

async function listTrackedProjectIds() {
  const rows = await db
    .select({ projectId: aiTrackers.projectId })
    .from(aiTrackers);
  return rows.map((row) => row.projectId);
}

export const AeoTaskRepository = {
  loadRunSignals,
  upsertCandidates,
  listTasks,
  getTask,
  listEvidence,
  listDrafts,
  mentionRate,
  setStatus,
  listUnmeasured,
  setMentionRateAfter,
  saveFormulation,
  insertDraft,
  listTrackedProjectIds,
};
