import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  aiMatches,
  aiObservations,
  aiRuns,
  alertEvents,
  alertRules,
  orgWebhookEvents,
  orgWebhooks,
  projects,
  rankCheckRuns,
  rankSnapshots,
  serverLogDaily,
} from "@/db/schema";
import { AI_BOTS } from "@/server/features/server-logs/serverLogBots";
import type { AlertCadence, AlertKind } from "@/shared/fork-alerts";

// Fork (alerts).
type AlertRule = typeof alertRules.$inferSelect;
export type AlertEvent = typeof alertEvents.$inferSelect;

// ---- Rules ----

function listRules(projectId: string) {
  return db
    .select()
    .from(alertRules)
    .where(eq(alertRules.projectId, projectId))
    .orderBy(alertRules.kind);
}

async function upsertRule(input: {
  projectId: string;
  kind: AlertKind;
  threshold: number;
  cadence: AlertCadence;
  enabled: boolean;
}): Promise<AlertRule> {
  const [row] = await db
    .insert(alertRules)
    .values({ id: crypto.randomUUID(), ...input })
    .onConflictDoUpdate({
      target: [alertRules.projectId, alertRules.kind],
      set: {
        threshold: input.threshold,
        cadence: input.cadence,
        enabled: input.enabled,
      },
    })
    .returning();
  if (!row) throw new Error("Failed to upsert alert_rule");
  return row;
}

// shortcut: loads every enabled rule each tick; add a due-time column and
// index if rule counts reach the thousands.
function listEnabledRules() {
  return db.select().from(alertRules).where(eq(alertRules.enabled, true));
}

async function markEvaluated(ruleId: string, at: string) {
  await db
    .update(alertRules)
    .set({ lastEvaluatedAt: at })
    .where(eq(alertRules.id, ruleId));
}

// ---- Events ----

/** Inserts unless the same (project, type, dedupe key) exists. */
async function insertEvent(input: {
  projectId: string;
  ruleId: string | null;
  type: string;
  dedupeKey: string;
  payload: string;
}): Promise<boolean> {
  const rows = await db
    .insert(alertEvents)
    // ISO like every other timestamp here, so range compares stay lexical.
    .values({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...input,
    })
    .onConflictDoNothing()
    .returning({ id: alertEvents.id });
  return rows.length > 0;
}

function listEvents(projectId: string, limit: number, since?: string) {
  return db
    .select()
    .from(alertEvents)
    .where(
      and(
        eq(alertEvents.projectId, projectId),
        since ? gte(alertEvents.createdAt, since) : undefined,
      ),
    )
    .orderBy(desc(alertEvents.createdAt))
    .limit(limit);
}

function hasEvent(projectId: string, type: string, dedupeKey: string) {
  return db
    .select({ id: alertEvents.id })
    .from(alertEvents)
    .where(
      and(
        eq(alertEvents.projectId, projectId),
        eq(alertEvents.type, type),
        eq(alertEvents.dedupeKey, dedupeKey),
      ),
    )
    .limit(1)
    .then((rows) => rows.length > 0);
}

function listDueEvents(now: string, maxAttempts: number, limit: number) {
  return db
    .select()
    .from(alertEvents)
    .where(
      and(
        isNull(alertEvents.deliveredAt),
        lt(alertEvents.attempts, maxAttempts),
        or(
          isNull(alertEvents.nextAttemptAt),
          lte(alertEvents.nextAttemptAt, now),
        ),
      ),
    )
    .orderBy(alertEvents.createdAt)
    .limit(limit);
}

async function markDelivered(id: string, at: string, note: string | null) {
  await db
    .update(alertEvents)
    .set({ deliveredAt: at, lastError: note })
    .where(eq(alertEvents.id, id));
}

async function markFailed(
  id: string,
  attempts: number,
  nextAttemptAt: string | null,
  error: string,
) {
  await db
    .update(alertEvents)
    .set({ attempts, nextAttemptAt, lastError: error.slice(0, 500) })
    .where(eq(alertEvents.id, id));
}

// ---- Projects and webhooks ----

async function getProject(projectId: string) {
  const [row] = await db
    .select({
      id: projects.id,
      name: projects.name,
      organizationId: projects.organizationId,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return row ?? null;
}

/** Enabled webhooks of an organization subscribed to an event type. */
function listWebhooksForEvent(organizationId: string, eventType: string) {
  return db
    .select({
      id: orgWebhooks.id,
      organizationId: orgWebhooks.organizationId,
      url: orgWebhooks.url,
      encryptedSecret: orgWebhooks.encryptedSecret,
    })
    .from(orgWebhooks)
    .innerJoin(orgWebhookEvents, eq(orgWebhookEvents.webhookId, orgWebhooks.id))
    .where(
      and(
        eq(orgWebhooks.organizationId, organizationId),
        eq(orgWebhooks.enabled, true),
        eq(orgWebhookEvents.eventType, eventType),
      ),
    );
}

/** Active projects whose organization has an enabled webhook for `eventType`. */
function listProjectsSubscribedTo(eventType: string) {
  return db
    .selectDistinct({ id: projects.id, name: projects.name })
    .from(projects)
    .innerJoin(
      orgWebhooks,
      eq(orgWebhooks.organizationId, projects.organizationId),
    )
    .innerJoin(orgWebhookEvents, eq(orgWebhookEvents.webhookId, orgWebhooks.id))
    .where(
      and(
        isNull(projects.archivedAt),
        eq(orgWebhooks.enabled, true),
        eq(orgWebhookEvents.eventType, eventType),
      ),
    );
}

async function listWebhooks(organizationId: string) {
  const hooks = await db
    .select({
      id: orgWebhooks.id,
      url: orgWebhooks.url,
      enabled: orgWebhooks.enabled,
      createdAt: orgWebhooks.createdAt,
    })
    .from(orgWebhooks)
    .where(eq(orgWebhooks.organizationId, organizationId))
    .orderBy(orgWebhooks.createdAt);
  if (hooks.length === 0) return [];
  const events = await db
    .select()
    .from(orgWebhookEvents)
    .where(
      inArray(
        orgWebhookEvents.webhookId,
        hooks.map((hook) => hook.id),
      ),
    );
  return hooks.map((hook) => ({
    ...hook,
    eventTypes: events
      .filter((event) => event.webhookId === hook.id)
      .map((event) => event.eventType),
  }));
}

async function createWebhook(input: {
  organizationId: string;
  url: string;
  encryptedSecret: string;
  eventTypes: string[];
}) {
  const id = crypto.randomUUID();
  await runBatch((tx) => [
    tx.insert(orgWebhooks).values({
      id,
      organizationId: input.organizationId,
      url: input.url,
      encryptedSecret: input.encryptedSecret,
    }),
    tx
      .insert(orgWebhookEvents)
      .values(
        input.eventTypes.map((eventType) => ({ webhookId: id, eventType })),
      ),
  ]);
  return id;
}

async function setWebhookEnabled(
  organizationId: string,
  id: string,
  enabled: boolean,
) {
  const rows = await db
    .update(orgWebhooks)
    .set({ enabled })
    .where(
      and(
        eq(orgWebhooks.id, id),
        eq(orgWebhooks.organizationId, organizationId),
      ),
    )
    .returning({ id: orgWebhooks.id });
  return rows.length > 0;
}

// ---- Data the rules read ----

/** The two latest finished AI visibility runs, newest first. */
function latestAiRuns(projectId: string) {
  return db
    .select({ id: aiRuns.id, completedAt: aiRuns.completedAt })
    .from(aiRuns)
    .where(
      and(
        eq(aiRuns.projectId, projectId),
        inArray(aiRuns.status, ["completed", "partial"]),
      ),
    )
    .orderBy(desc(aiRuns.completedAt))
    .limit(2);
}

/** Completed answers in a run, and how many of them mention the own brand. */
async function aiRunMentionRate(runId: string) {
  const [row] = await db
    .select({
      answers: sql<number>`count(distinct ${aiObservations.id})`,
      mentioned: sql<number>`count(distinct case when ${aiMatches.own} and ${aiMatches.mentioned} then ${aiObservations.id} end)`,
    })
    .from(aiObservations)
    .leftJoin(aiMatches, eq(aiMatches.observationId, aiObservations.id))
    .where(
      and(
        eq(aiObservations.runId, runId),
        eq(aiObservations.status, "completed"),
      ),
    );
  const answers = Number(row?.answers ?? 0);
  return answers > 0 ? (Number(row?.mentioned ?? 0) / answers) * 100 : null;
}

/** Distinct (competitor domain, prompt) pairs mentioned in a run. */
function aiRunCompetitorPrompts(runId: string) {
  return db
    .selectDistinct({
      domain: aiMatches.domain,
      promptId: aiObservations.promptId,
    })
    .from(aiMatches)
    .innerJoin(aiObservations, eq(aiObservations.id, aiMatches.observationId))
    .where(
      and(
        eq(aiObservations.runId, runId),
        eq(aiMatches.own, false),
        eq(aiMatches.mentioned, true),
      ),
    );
}

/** Latest finished full rank check and the one before it of the same tracker. */
async function latestRankRuns(projectId: string) {
  const finished = and(
    eq(rankCheckRuns.status, "completed"),
    eq(rankCheckRuns.isSubsetRun, false),
  );
  const [latest] = await db
    .select({
      id: rankCheckRuns.id,
      configId: rankCheckRuns.configId,
      startedAt: rankCheckRuns.startedAt,
    })
    .from(rankCheckRuns)
    .where(and(eq(rankCheckRuns.projectId, projectId), finished))
    .orderBy(desc(rankCheckRuns.startedAt))
    .limit(1);
  if (!latest) return null;
  const [previous] = await db
    .select({ id: rankCheckRuns.id })
    .from(rankCheckRuns)
    .where(
      and(
        eq(rankCheckRuns.configId, latest.configId),
        finished,
        lt(rankCheckRuns.startedAt, latest.startedAt),
      ),
    )
    .orderBy(desc(rankCheckRuns.startedAt))
    .limit(1);
  return { latestId: latest.id, previousId: previous?.id ?? null };
}

function rankPositions(runId: string) {
  return db
    .select({
      keyword: rankSnapshots.keyword,
      device: rankSnapshots.device,
      position: rankSnapshots.position,
    })
    .from(rankSnapshots)
    .where(eq(rankSnapshots.runId, runId));
}

/** AI crawler hits per logged day, newest first. */
function aiCrawlerHitsByDay(projectId: string, days: number) {
  return db
    .select({
      date: serverLogDaily.date,
      hits: sql<number>`sum(${serverLogDaily.hits})`,
    })
    .from(serverLogDaily)
    .where(
      and(
        eq(serverLogDaily.projectId, projectId),
        inArray(serverLogDaily.bot, [...AI_BOTS]),
      ),
    )
    .groupBy(serverLogDaily.date)
    .orderBy(desc(serverLogDaily.date))
    .limit(days);
}

export const AlertRepository = {
  listRules,
  upsertRule,
  listEnabledRules,
  markEvaluated,
  insertEvent,
  listEvents,
  hasEvent,
  listDueEvents,
  markDelivered,
  markFailed,
  getProject,
  listWebhooksForEvent,
  listProjectsSubscribedTo,
  listWebhooks,
  createWebhook,
  setWebhookEnabled,
  latestAiRuns,
  aiRunMentionRate,
  aiRunCompetitorPrompts,
  latestRankRuns,
  rankPositions,
  aiCrawlerHitsByDay,
};
