/* eslint-disable max-lines -- fork: the appended fork tables push past 400 (FORK.md) */
import {
  sqliteTable,
  text,
  uniqueIndex,
  index,
  integer,
  real,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { organization } from "./better-auth-schema";
import { projects } from "./app.schema";
import { aiMatches, aiPrompts, aiTrackers } from "./ai-visibility.schema";

// Connected Google Search Console property per project.
// OAuth tokens live in the better-auth `account` table under providerId
// "google-search-console"; this row only records which verified property maps
// to a project and whose grant to use when calling the GSC API.
export const gscConnections = sqliteTable(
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
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    // One selected property per project in v1; switching replaces the row.
    uniqueIndex("gsc_connections_project_idx").on(table.projectId),
    index("gsc_connections_organization_idx").on(table.organizationId),
  ],
);

// Fork (Bing Webmaster Tools): one Bing site per project. The API key is
// encrypted with BETTER_AUTH_SECRET and never returned to the client.
export const bingConnections = sqliteTable(
  "bing_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // As GetUserSites returns it, e.g. "https://example.com/".
    siteUrl: text("site_url").notNull(),
    encryptedApiKey: text("encrypted_api_key").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [uniqueIndex("bing_connections_project_idx").on(table.projectId)],
);

// Fork (Microsoft Clarity): one Clarity project per OpenSEO project. The Data
// Export token is encrypted with BETTER_AUTH_SECRET and never returned to the
// client. Clarity only serves the last 1-3 days, so a daily cron stores
// snapshots in clarity_snapshots.
export const clarityConnections = sqliteTable(
  "clarity_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Label only (the token is already scoped to one Clarity project).
    clarityProjectId: text("clarity_project_id"),
    encryptedToken: text("encrypted_token").notNull(),
    connectedByUserId: text("connected_by_user_id").notNull(),
    lastSnapshotAt: text("last_snapshot_at"),
    lastError: text("last_error"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("clarity_connections_project_idx").on(table.projectId),
  ],
);

// One row per project, UTC fetch day and dimension ("" = site totals). `data`
// is Clarity's raw JSON answer for the 24 hours before `fetched_at`.
export const claritySnapshots = sqliteTable(
  "clarity_snapshots",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    snapshotDate: text("snapshot_date").notNull(),
    dimension: text("dimension").notNull(),
    data: text("data").notNull(),
    fetchedAt: text("fetched_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("clarity_snapshots_day_idx").on(
      table.projectId,
      table.snapshotDate,
      table.dimension,
    ),
  ],
);

// Fork (server logs): one ingest token per project (SHA-256 hash only) for the
// script that aggregates the web server's access logs and posts daily totals.
export const serverLogSources = sqliteTable(
  "server_log_sources",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    lastIngestAt: text("last_ingest_at"),
    lastIngestDate: text("last_ingest_date"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("server_log_sources_project_idx").on(table.projectId),
    uniqueIndex("server_log_sources_token_idx").on(table.tokenHash),
  ],
);

// Daily hits per path, status and bot class. No IPs, user agents or referrers.
export const serverLogDaily = sqliteTable(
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

// Fork (personas): who a project's AI prompts are for. See FORK.md.
export const projectPersonas = sqliteTable(
  "project_personas",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("project_personas_project_idx").on(table.projectId)],
);

// Fork (personas): persona, intent and stage of an AI prompt. Kept out of
// ai_prompts so the upstream table stays untouched.
export const aiPromptMeta = sqliteTable(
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
    // Null: detect from the prompt text and the project's brand.
    branded: integer("branded", { mode: "boolean" }),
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

export const aiPromptTags = sqliteTable(
  "ai_prompt_tags",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    color: text("color"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("ai_prompt_tags_project_name_idx").on(
      table.projectId,
      table.normalizedName,
    ),
  ],
);

export const aiPromptTagAssignments = sqliteTable(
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
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("ai_prompt_tag_assignments_unique_idx").on(
      table.promptId,
      table.tagId,
    ),
    index("ai_prompt_tag_assignments_tag_idx").on(table.projectId, table.tagId),
  ],
);
// Fork (sentiment): how one AI answer speaks about one brand it mentions.
// `quote` is checked to appear verbatim in the answer before it is stored.
export const aiMatchSentiment = sqliteTable(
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

// Fork settings per AI tracker. No row means the defaults.
export const aiTrackerForkSettings = sqliteTable("ai_tracker_fork_settings", {
  trackerId: text("tracker_id")
    .primaryKey()
    .references(() => aiTrackers.id, { onDelete: "cascade" }),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  sentimentEnabled: integer("sentiment_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
});
// Fork (alerts): signed webhooks per organization. The signing secret is
// encrypted with BETTER_AUTH_SECRET (HMAC needs it at send time) and never
// returned to the client after creation. Managed only in the UI, not via MCP.
export const orgWebhooks = sqliteTable(
  "org_webhooks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    encryptedSecret: text("encrypted_secret").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("org_webhooks_org_idx").on(table.organizationId)],
);

// Which event types (`alert.<kind>`, `digest.weekly`) a webhook receives.
export const orgWebhookEvents = sqliteTable(
  "org_webhook_events",
  {
    webhookId: text("webhook_id")
      .notNull()
      .references(() => orgWebhooks.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
  },
  (table) => [primaryKey({ columns: [table.webhookId, table.eventType] })],
);

// One rule per project and kind.
export const alertRules = sqliteTable(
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
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    lastEvaluatedAt: text("last_evaluated_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("alert_rules_project_kind_idx").on(table.projectId, table.kind),
  ],
);

// What a rule found (or a weekly digest), queued for webhook delivery. The
// dedupe key (e.g. the AI run id) keeps one condition from alerting twice.
export const alertEvents = sqliteTable(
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
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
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

// Fork (brand memory): agents propose one-sentence notes; only notes a person
// accepted reach get_brand_memory.
export const brandMemoryNotes = sqliteTable(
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
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("brand_memory_notes_project_idx").on(table.projectId, table.status),
  ],
);
// Fork (AEO tasks): one task per (project, topic_key). Done or dismissed tasks
// stay, so the same topic is never opened again. See
// drizzle/sqlite/9005_fork_aeo_tasks.sql.
export const aeoTasks = sqliteTable(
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
    // One step per line, written by the weekly formulation.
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

export const aeoTaskEvidence = sqliteTable(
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

export const aeoTaskDrafts = sqliteTable(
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
