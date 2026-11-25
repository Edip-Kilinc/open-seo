import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { ALERT_EVALUATORS } from "@/server/features/alerts/alertEvaluators";
import {
  AlertRepository,
  type AlertEvent,
} from "@/server/features/alerts/AlertRepository";
import { signWebhook } from "@/server/features/alerts/webhookSignature";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { AppError } from "@/server/lib/errors";
import { publicFetch } from "@/server/lib/public-fetch";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  ALERT_KINDS,
  DIGEST_EVENT_TYPE,
  type AlertCadence,
  type AlertKind,
} from "@/shared/fork-alerts";

// Fork (alerts): rules evaluated in the 5-minute cron, events delivered to the
// organization's signed webhooks with retry and backoff. Delivery is
// at-least-once; receivers dedupe on `event_id`.

const HOUR = 3_600_000;
// "instant" is hourly: the data behind every rule changes a few times a day
// at most, and gsc_drop calls Google.
const CADENCE_MS: Record<AlertCadence, number> = {
  instant: HOUR,
  daily: 24 * HOUR,
  weekly: 7 * 24 * HOUR,
};
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * HOUR, 12 * HOUR];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const EVENTS_PER_TICK = 25;
const SEND_TIMEOUT_MS = 10_000;

async function getEncryptionKey(): Promise<string> {
  const secret = (await getOptionalEnvValue("BETTER_AUTH_SECRET"))?.trim();
  if (!secret) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      "Set BETTER_AUTH_SECRET to store a webhook secret. It encrypts the secret.",
    );
  }
  return secret;
}

/** https only, and never a private, loopback or internal host. */
async function validateWebhookUrl(raw: string): Promise<string> {
  const parsed = URL.parse(raw.trim());
  if (!parsed || parsed.protocol !== "https:") {
    throw new AppError("VALIDATION_ERROR", "Webhook URLs must use https.");
  }
  return normalizeAndValidateStartUrl(parsed.toString());
}

// ---- Webhooks (UI only, never MCP) ----

async function createWebhook(input: {
  organizationId: string;
  url: string;
  eventTypes: string[];
}) {
  const url = await validateWebhookUrl(input.url);
  const secret = `whsec_${[...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
  const id = await AlertRepository.createWebhook({
    organizationId: input.organizationId,
    url,
    encryptedSecret: await symmetricEncrypt({
      key: await getEncryptionKey(),
      data: secret,
    }),
    eventTypes: input.eventTypes,
  });
  // The only time the secret leaves the server.
  return { id, secret };
}

async function setWebhookEnabled(
  organizationId: string,
  id: string,
  enabled: boolean,
) {
  if (!(await AlertRepository.setWebhookEnabled(organizationId, id, enabled)))
    throw new AppError("NOT_FOUND");
}

// ---- Rules and events ----

async function saveRule(input: {
  projectId: string;
  kind: AlertKind;
  threshold: number;
  cadence: AlertCadence;
  enabled: boolean;
}) {
  return AlertRepository.upsertRule(input);
}

function toEventView(event: AlertEvent) {
  return {
    id: event.id,
    type: event.type,
    createdAt: event.createdAt,
    deliveredAt: event.deliveredAt,
    attempts: event.attempts,
    lastError: event.lastError,
    data: JSON.parse(event.payload) as unknown,
  };
}

async function listEvents(projectId: string, limit = 50) {
  const events = await AlertRepository.listEvents(projectId, limit);
  return events.map(toEventView);
}

// ---- Cron ----

function isAlertKind(kind: string): kind is AlertKind {
  return (ALERT_KINDS as readonly string[]).includes(kind);
}

async function evaluateDueRules(now: Date) {
  const rules = await AlertRepository.listEnabledRules();
  let created = 0;
  for (const rule of rules) {
    if (!isAlertKind(rule.kind)) continue;
    const last = rule.lastEvaluatedAt ? Date.parse(rule.lastEvaluatedAt) : 0;
    if (now.getTime() - last < CADENCE_MS[rule.cadence]) continue;
    await AlertRepository.markEvaluated(rule.id, now.toISOString());
    try {
      const finding = await ALERT_EVALUATORS[rule.kind](
        rule.projectId,
        rule.threshold,
        now,
      );
      if (!finding) continue;
      const inserted = await AlertRepository.insertEvent({
        projectId: rule.projectId,
        ruleId: rule.id,
        type: `alert.${rule.kind}`,
        dedupeKey: finding.dedupeKey,
        payload: JSON.stringify({ threshold: rule.threshold, ...finding.data }),
      });
      if (inserted) created++;
    } catch (error) {
      console.error(`[alerts] rule ${rule.id} (${rule.kind}) failed:`, error);
    }
  }
  return created;
}

/** Monday 00:00 UTC of the week `now` falls in. */
function weekStart(now: Date): Date {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}

/** Once a week per subscribed project: last week's alerts plus KPIs. */
async function queueWeeklyDigests(now: Date) {
  const end = weekStart(now);
  const start = new Date(end.getTime() - 7 * 24 * HOUR);
  const key = start.toISOString().slice(0, 10);
  const projects =
    await AlertRepository.listProjectsSubscribedTo(DIGEST_EVENT_TYPE);
  let created = 0;
  for (const project of projects) {
    if (await AlertRepository.hasEvent(project.id, DIGEST_EVENT_TYPE, key))
      continue;
    const events = (
      await AlertRepository.listEvents(project.id, 200, start.toISOString())
    ).filter(
      (event) =>
        event.type !== DIGEST_EVENT_TYPE && event.createdAt < end.toISOString(),
    );
    const [aiRun] = await AlertRepository.latestAiRuns(project.id);
    const rankRuns = await AlertRepository.latestRankRuns(project.id);
    const [aiMentionRate, rankRows, crawlerDays] = await Promise.all([
      aiRun ? AlertRepository.aiRunMentionRate(aiRun.id) : null,
      rankRuns ? AlertRepository.rankPositions(rankRuns.latestId) : [],
      AlertRepository.aiCrawlerHitsByDay(project.id, 7),
    ]);
    const payload = {
      weekStart: key,
      weekEnd: new Date(end.getTime() - 1).toISOString().slice(0, 10),
      alerts: events.map(toEventView),
      kpis: {
        aiMentionRate:
          aiMentionRate === null ? null : Math.round(aiMentionRate * 10) / 10,
        rankKeywordsTracked: rankRows.length,
        rankKeywordsTop10: rankRows.filter(
          (row) => row.position !== null && row.position <= 10,
        ).length,
        aiCrawlerHitsLast7LoggedDays: crawlerDays.reduce(
          (sum, row) => sum + Number(row.hits),
          0,
        ),
      },
    };
    if (
      await AlertRepository.insertEvent({
        projectId: project.id,
        ruleId: null,
        type: DIGEST_EVENT_TYPE,
        dedupeKey: key,
        payload: JSON.stringify(payload),
      })
    )
      created++;
  }
  return created;
}

async function sendOne(
  webhook: { url: string; encryptedSecret: string },
  body: string,
  eventId: string,
) {
  const secret = await symmetricDecrypt({
    key: await getEncryptionKey(),
    data: webhook.encryptedSecret,
  });
  // Re-validate at send time: DNS may point somewhere else by now.
  const url = await validateWebhookUrl(webhook.url);
  const timestamp = Math.floor(Date.now() / 1000);
  const response = await publicFetch(url, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      "user-agent": "OpenSEO-Webhooks/1.0",
      "x-openseo-event-id": eventId,
      "x-openseo-timestamp": String(timestamp),
      "x-openseo-signature": await signWebhook(secret, timestamp, body),
    },
    body,
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  void response.body?.cancel().catch(() => {});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

async function deliverEvent(event: AlertEvent, now: Date) {
  const project = await AlertRepository.getProject(event.projectId);
  if (!project) return;
  const webhooks = (
    await AlertRepository.listWebhooksForEvent(
      project.organizationId,
      event.type,
    )
  )
    // Tenant guard: only ever send a project's data to its own organization.
    .filter((webhook) => webhook.organizationId === project.organizationId);
  if (webhooks.length === 0) {
    await AlertRepository.markDelivered(
      event.id,
      now.toISOString(),
      "no webhook subscribed",
    );
    return;
  }
  const body = JSON.stringify({
    event_id: event.id,
    type: event.type,
    created_at: event.createdAt,
    project: { id: project.id, name: project.name },
    data: JSON.parse(event.payload) as unknown,
  });
  const results = await Promise.allSettled(
    webhooks.map((webhook) => sendOne(webhook, body, event.id)),
  );
  const errors = results.flatMap((result) =>
    result.status === "rejected" ? [String(result.reason)] : [],
  );
  if (errors.length === 0) {
    await AlertRepository.markDelivered(event.id, now.toISOString(), null);
    return;
  }
  // A retry re-sends to every subscribed webhook; event_id makes it idempotent.
  const attempts = event.attempts + 1;
  const delay = RETRY_DELAYS_MS[attempts - 1];
  await AlertRepository.markFailed(
    event.id,
    attempts,
    delay === undefined ? null : new Date(now.getTime() + delay).toISOString(),
    errors.join("; "),
  );
}

async function deliverDueEvents(now: Date) {
  const events = await AlertRepository.listDueEvents(
    now.toISOString(),
    MAX_ATTEMPTS,
    EVENTS_PER_TICK,
  );
  for (const event of events) {
    try {
      await deliverEvent(event, now);
    } catch (error) {
      console.error(`[alerts] delivering ${event.id} failed:`, error);
    }
  }
  return events.length;
}

async function runTick(now = new Date()) {
  const alerts = await evaluateDueRules(now);
  const digests = await queueWeeklyDigests(now);
  const delivered = await deliverDueEvents(now);
  return { alerts, digests, delivered };
}

export const AlertService = {
  createWebhook,
  setWebhookEnabled,
  listWebhooks: AlertRepository.listWebhooks,
  listRules: AlertRepository.listRules,
  saveRule,
  listEvents,
  runTick,
};
