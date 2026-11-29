/* eslint-disable max-lines -- fork: the appended fork tables push past 400 (FORK.md) */
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  real,
  text,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { organization } from "./better-auth-schema";
import { projects } from "./app.schema";
import { aiMatches, aiPrompts, aiTrackers } from "./ai-visibility.schema";

// See src/db/pg/app.schema.ts for why timestamps are ISO-8601 UTC text.
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// Connected Google Search Console property per project.
// OAuth tokens live in the better-auth `account` table under providerId
// "google-search-console"; this row only records which verified property maps
// to a project and whose grant to use when calling the GSC API.
export const gscConnections = pgTable(
  "gsc_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Stored verbatim from sites.list — "sc-domain:example.com" or
    // "https://example.com/". Never normalize; GSC matches it byte-for-byte.
    siteUrl: text("site_url").notNull(),
    // Whose google-search-console grant getAccessToken should use.
    connectedByUserId: text("connected_by_user_id").notNull(),
    gscAccountId: text("gsc_account_id"),
    connectedAccountEmail: text("connected_account_email"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    // One selected property per project in v1; switching replaces the row.
    uniqueIndex("gsc_connections_project_idx").on(table.projectId),
    index("gsc_connections_organization_idx").on(table.organizationId),
  ],
);

// Fork (Bing Webmaster Tools): see src/db/gsc.schema.ts.
export const bingConnections = pgTable(
  "bing_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    siteUrl: text("site_url").notNull(),
    encryptedApiKey: text("encrypted_api_key").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [uniqueIndex("bing_connections_project_idx").on(table.projectId)],
);

// Fork (Microsoft Clarity): see src/db/gsc.schema.ts.
export const clarityConnections = pgTable(
  "clarity_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    clarityProjectId: text("clarity_project_id"),
    encryptedToken: text("encrypted_token").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    lastSnapshotAt: text("last_snapshot_at"),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("clarity_connections_project_idx").on(table.projectId),
  ],
);

export const claritySnapshots = pgTable(
  "clarity_snapshots",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    snapshotDate: text("snapshot_date").notNull(),
    dimension: text("dimension").notNull(),
    data: text("data").notNull(),
    fetchedAt: text("fetched_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("clarity_snapshots_day_idx").on(
      table.projectId,
      table.snapshotDate,
      table.dimension,
    ),
  ],
);

// Fork (server logs): see src/db/gsc.schema.ts.
export const serverLogSources = pgTable(
  "server_log_sources",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    lastIngestAt: text("last_ingest_at"),
    lastIngestDate: text("last_ingest_date"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("server_log_sources_project_idx").on(table.projectId),
    uniqueIndex("server_log_sources_token_idx").on(table.tokenHash),
  ],
);

export const serverLogDaily = pgTable(
  "server_log_daily",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    path: text("path").notNull(),
    status: integer("status").notNull(),
    bot: text("bot").notNull(),
    hits: integer("hits").notNull(),
  },
  (table) => [
    uniqueIndex("server_log_daily_row_idx").on(
      table.projectId,
      table.date,
      table.path,
      table.status,
      table.bot,
    ),
  ],
);

// Fork (personas). Mirrors src/db/gsc.schema.ts.
export const projectPersonas = pgTable(
  "project_personas",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [index("project_personas_project_idx").on(table.projectId)],
);

export const aiPromptMeta = pgTable(
  "ai_prompt_meta",
  {
    promptId: text("prompt_id")
      .primaryKey()
      .references(() => aiPrompts.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    personaId: text("persona_id").references(() => projectPersonas.id, {
      onDelete: "set null",
    }),
    intent: text("intent", {
      enum: [
        "awareness",
        "consideration",
        "comparison",
        "recommendation",
        "purchase",
        "brand",
      ],
    }),
    stage: text("stage", {
      enum: ["problem", "solution", "comparison", "vendor", "brand"],
    }),
    branded: boolean("branded"),
    source: text("source", {
      enum: ["manual", "research", "persona_generator"],
    })
      .notNull()
      .default("manual"),
  },
  (table) => [
    index("ai_prompt_meta_project_idx").on(table.projectId, table.personaId),
  ],
);

export const aiPromptTags = pgTable(
  "ai_prompt_tags",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    color: text("color"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("ai_prompt_tags_project_name_idx").on(
      table.projectId,
      table.normalizedName,
    ),
  ],
);

export const aiPromptTagAssignments = pgTable(
  "ai_prompt_tag_assignments",
  {
    promptId: text("prompt_id")
      .notNull()
      .references(() => aiPrompts.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => aiPromptTags.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("ai_prompt_tag_assignments_unique_idx").on(
      table.promptId,
      table.tagId,
    ),
    index("ai_prompt_tag_assignments_tag_idx").on(table.projectId, table.tagId),
  ],
);
// Fork (sentiment): see src/db/gsc.schema.ts.
export const aiMatchSentiment = pgTable(
  "ai_match_sentiment",
  {
    matchId: text("match_id")
      .primaryKey()
      .references(() => aiMatches.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    label: text("label", {
      enum: ["positive", "neutral", "negative"],
    }).notNull(),
    score: real("score").notNull(),
    reason: text("reason").notNull(),
    quote: text("quote").notNull(),
    model: text("model").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("ai_match_sentiment_project_idx").on(table.projectId)],
);

export const aiTrackerForkSettings = pgTable("ai_tracker_fork_settings", {
  trackerId: text("tracker_id")
    .primaryKey()
    .references(() => aiTrackers.id, { onDelete: "cascade" }),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  sentimentEnabled: boolean("sentiment_enabled").notNull().default(true),
});
export const orgWebhooks = pgTable(
  "org_webhooks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    encryptedSecret: text("encrypted_secret").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [index("org_webhooks_org_idx").on(table.organizationId)],
);

export const orgWebhookEvents = pgTable(
  "org_webhook_events",
  {
    webhookId: text("webhook_id")
      .notNull()
      .references(() => orgWebhooks.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
  },
  (table) => [primaryKey({ columns: [table.webhookId, table.eventType] })],
);

export const alertRules = pgTable(
  "alert_rules",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    threshold: real("threshold").notNull(),
    cadence: text("cadence", {
      enum: ["instant", "daily", "weekly"],
    }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastEvaluatedAt: text("last_evaluated_at"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("alert_rules_project_kind_idx").on(table.projectId, table.kind),
  ],
);

export const alertEvents = pgTable(
  "alert_events",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    ruleId: text("rule_id").references(() => alertRules.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    payload: text("payload").notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
    deliveredAt: text("delivered_at"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at"),
    lastError: text("last_error"),
  },
  (table) => [
    uniqueIndex("alert_events_dedupe_idx").on(
      table.projectId,
      table.type,
      table.dedupeKey,
    ),
    index("alert_events_due_idx").on(table.deliveredAt, table.nextAttemptAt),
  ],
);

export const brandMemoryNotes = pgTable(
  "brand_memory_notes",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    origin: text("origin", {
      enum: ["user_correction", "agent", "review"],
    }).notNull(),
    sourceRef: text("source_ref"),
    status: text("status", { enum: ["proposed", "accepted", "rejected"] })
      .notNull()
      .default("proposed"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    index("brand_memory_notes_project_idx").on(table.projectId, table.status),
  ],
);
// Fork (AEO tasks): see src/db/gsc.schema.ts.
export const aeoTasks = pgTable(
  "aeo_tasks",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type", {
      enum: [
        "citation_gap",
        "weak_prompt",
        "missing_page",
        "refresh_page",
        "third_party",
        "fact_error",
        "negative_sentiment",
      ],
    }).notNull(),
    topicKey: text("topic_key").notNull(),
    title: text("title").notNull(),
    rationale: text("rationale").notNull(),
    steps: text("steps"),
    priority: integer("priority").notNull(),
    priorityBreakdown: text("priority_breakdown").notNull(),
    status: text("status", {
      enum: ["open", "in_progress", "done", "dismissed"],
    })
      .notNull()
      .default("open"),
    mentionRateBefore: real("mention_rate_before"),
    mentionRateAfter: real("mention_rate_after"),
    formulatedAt: text("formulated_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    doneAt: text("done_at"),
  },
  (table) => [
    uniqueIndex("aeo_tasks_project_topic_idx").on(
      table.projectId,
      table.topicKey,
    ),
    index("aeo_tasks_project_status_idx").on(
      table.projectId,
      table.status,
      table.priority,
    ),
  ],
);

export const aeoTaskEvidence = pgTable(
  "aeo_task_evidence",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => aeoTasks.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: ["prompt", "answer", "source", "gsc_query", "gsc_page", "fact"],
    }).notNull(),
    refId: text("ref_id"),
    value: text("value"),
  },
  (table) => [index("aeo_task_evidence_task_idx").on(table.taskId)],
);

export const aeoTaskDrafts = pgTable(
  "aeo_task_drafts",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => aeoTasks.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    markdown: text("markdown").notNull(),
    model: text("model").notNull(),
    costUsd: real("cost_usd").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("aeo_task_drafts_task_idx").on(table.taskId, table.createdAt),
  ],
);
