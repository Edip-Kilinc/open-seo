# Fork: open-seo-vertion

Fork of https://github.com/every-app/open-seo with these additions: native
Bing Webmaster Tools and Microsoft Clarity integrations, a report of all
GA4 events (not only key events), server log stats and sentiment in AI
visibility answers. Everything else follows upstream.
Fork of https://github.com/every-app/open-seo with three additions: native
Bing Webmaster Tools and Microsoft Clarity integrations, and a report of all
GA4 events (not only key events), plus server logs and AI referral traffic
from GA4. Everything else follows upstream.

## What the fork adds

- Bing API key per project (Settings → Integrations → "Bing Webmaster Tools"),
  stored encrypted with `BETTER_AUTH_SECRET` (`better-auth/crypto`), never sent
  to the client.
- Dashboard card "Bing", page "Bing Insights" under My Site
  (`/p/$projectId/bing`), MCP tools `get_bing_performance` and
  `get_bing_backlinks` (read only, no credits), `bing` entry in `/api/health`.
- Image workflow `.github/workflows/fork-image.yml`: builds the standalone
  image as `ghcr.io/<owner>/open-seo-standalone` on push to `main`.

- Microsoft Clarity Data Export token per project (Settings → Integrations →
  "Microsoft Clarity"), encrypted the same way. Clarity's API only serves the
  last 1-3 days with 10 requests per project per day, so the daily cron
  (`17 3 * * *`, `src/server.ts` `scheduled`) stores a snapshot of the last
  24 h in `clarity_snapshots`: totals plus URL, Source and Device breakdowns
  (4 requests). Connecting takes the first snapshot at once (another 4).
  Dashboard card "Clarity", page "Clarity Insights" (`/p/$projectId/clarity`),
  MCP tool `get_clarity_insights` (reads stored snapshots only), `clarity`
  entry in `/api/health`.
- GA4 report kind `events` (eventCount, totalUsers for every event; breakdown
  by event, page path, `customEvent:<param>` or session source/medium; filter
  by event names; all channels by default). MCP tool
  `get_google_analytics_events`, dashboard card "GA4 events", page
  "GA4 Events" (`/p/$projectId/ga4-events`). Parameters must be registered in
  GA4 as event-scoped custom dimensions.
- GA4 report kind `ai_referrals`: sessions, engaged sessions, key events and
  total users from AI assistants (ChatGPT, Perplexity, Gemini, Copilot,
  Claude, You.com, Phind, Meta AI, Grok, DeepSeek, Mistral), matched with one
  PARTIAL_REGEXP on `sessionSource` and grouped by assistant; breakdown by
  assistant, landing page or date. Hosts and names:
  `src/server/features/ga4/fork/aiReferralSources.ts`. MCP tool
  `get_google_analytics_ai_referrals`, dashboard card "AI referrals", page
  "AI Referrals" (`/p/$projectId/ai-referrals`: daily trend of the top five
  assistants, table by assistant, top landing pages, conversion rate vs.
  Organic Search). AI clicks without a referrer count as direct and are
  missing here.
- Server logs (AI crawlers): `scripts/fork/server-logs.py` reads a day's
  access log (over SSH or a local .gz), keeps only date, path without query,
  status, bot class and hits, and posts that to `POST /api/fork/server-logs`
  with a per-project ingest token (Settings → Integrations → "Server logs",
  only its SHA-256 is stored). Table `server_log_daily`; a day is replaced on
  re-send. MCP tool `get_server_log_stats`, dashboard card "AI-Crawler", page
  "Server Logs" (`/p/$projectId/server-logs`), `serverLogs` in `/api/health`.
  Bot classes: `src/server/features/server-logs/serverLogBots.ts` and the
  script (keep both in step). The runtime itself cannot use SSH, so the
  script runs on a host with access to the logs (see the script's header).
- Personas, intent, buyer stage and tags on AI prompts: tables
  `project_personas` (max 8 per project), `ai_prompt_meta` (one row per
  `ai_prompts` row: persona, intent, stage, branded override, source),
  `ai_prompt_tags`, `ai_prompt_tag_assignments`, all with `project_id`. The
  service checks prompt, persona and tag IDs against the project before every
  write. An edited prompt is archived and re-created upstream; the new row gets
  the old row's meta and tags. Section "Personas" on the context page (CRUD,
  "Suggest personas", per persona "Suggest prompts" + "Track", coverage line:
  persona/stage without prompts, branded share > 30 %). Prompt list: filter by
  persona/intent/stage/tag and a table to set them. AI visibility results
  (app, MCP results/sources/export) take optional `personaId`, `intent`,
  `stage`, `tagId`. MCP tools `list_personas`, `save_persona`,
  `generate_persona_prompts` (one billed OpenRouter call, returns suggestions,
  saves nothing), `tag_ai_prompts`. Generator calls take `maxCostUsd` and are
  refused when `PERSONA_GENERATION_MAX_COST_USD` ($0.05, upper bound per call)
  is higher; the app asks for confirmation with that estimate first. "Track"
  saves through `TrackerPatchReview` (tracking cost review). Limits: 8
  personas per project, 15 suggested prompts per persona.
- Sentiment in AI answers: after an AI visibility run (after late reads and
  settle), the workflow step `fork-sentiment` rates every mentioned brand
  (own and competitors) without a rating, up to 10 answers per OpenRouter call
  (`OPENROUTER_MODEL`, low effort), billed as research spend
  (`ai_visibility_sentiment`, no-op on self-host). Ratings whose quote is not
  verbatim in `answer_markdown` are stored as neutral, "Not verifiable".
  Table `ai_match_sentiment`; `ai_tracker_fork_settings.sentiment_enabled`
  turns it off per tracker (no row = on; no UI, set it in SQL). Results,
  answers and MCP outputs carry `brands[].sentiment` (label, score, reason,
  quote); results/sources/export take an optional `sentiment` filter on your
  brand's label. Cost estimate: `sentimentCostUsd` at
  `AI_SENTIMENT_USD_PER_ANSWER` (0.001 $) per answer, shown as its own line.
  UI: "Sentiment" column in the prompt table, summary above it and on the
  prompt page.
- Fact check for AI answers (AI Visibility → "Fact Check",
  `/p/$projectId/ai-visibility/fact-check`). Facts per project in
  `project_facts` (category + one sentence + optional source URL), entered by
  hand or via "Suggest facts" (one OpenRouter call from project context and
  key pages; nothing is saved until confirmed). Switch per tracker in
  `ai_tracker_fact_check` (no row = off). After `finalize`, the workflow step
  `fact-check` (`src/server/features/ai-visibility/fork/factCheckStep.ts`)
  sends each answer of the run that mentions the own brand to one OpenRouter
  call that extracts brand claims with literal quotes and compares them with
  the project's facts. Only contradictions are stored in `ai_fact_findings`
  (status open/fixed/ignored); quotes not literally in the answer and fact
  ids not in the passed list are dropped. No facts means no call and no cost.
  Spend is billed via `withResearchAdmission`/`billResearchSpend` (no-op on
  self-host). The cost estimate shows `factCheckCostUsd` (upper bound
  $0.002 per answer) when the switch is on. Late answers (read after
  finalize) are not checked. MCP tools `list_project_facts`,
  `save_project_fact`, `list_fact_findings`.
- AEO tasks (AI Visibility → "AEO Tasks", `/p/$projectId/ai-visibility/tasks`).
  Stage 1, free rules in `src/server/features/aeo-tasks/aeoTaskRules.ts`, one
  function per type: `citation_gap`, `weak_prompt`, `missing_page`,
  `refresh_page`, `third_party`, `fact_error` (open `ai_fact_findings`),
  `negative_sentiment` (own brand, `ai_match_sentiment`). They read the
  latest two runs, key pages, competitors and (daily only) GSC query+page rows
  of the last 28 days. Candidates merge by `topic_key`; one task per
  (project, topic_key) (unique index), so done/dismissed topics are never
  reopened. Priority 0-100 = impact (prompts, persona prompts, GSC
  impressions, engines) × feasibility per type; `priority_breakdown` (JSON
  text) holds the parts, which add up to the priority. Runs as workflow step
  `fork-aeo-tasks` after `fork-sentiment` (free, never fails the run) and in
  the daily cron (`AeoTaskService.runDaily`), which also stores the mention
  rate 4 weeks after a task was set to done (`mention_rate_before` is stored
  on done). Stage 2: "Write steps for top 10" (top 10 open tasks not worded in
  the last 7 days, one OpenRouter call, `AEO_FORMULATE_MAX_COST_USD` $0.05);
  output that does not cite the task's own evidence ids is dropped. Stage 3:
  "Create draft" per task (one call, `AEO_DRAFT_MAX_COST_USD` $0.20), Markdown
  stored in `aeo_task_drafts`. Both need `maxCostUsd` and confirm the estimate
  first; billed via `withResearchAdmission`/`billResearchSpend`. Tables
  `aeo_tasks`, `aeo_task_evidence` (kind prompt/answer/source/gsc_query/
  gsc_page/fact, ref_id or value), `aeo_task_drafts`, all with `project_id`.
  MCP tools `list_aeo_tasks`, `get_aeo_task`, `update_aeo_task_status`,
  `draft_aeo_task` (requires `maxCostUsd`). Not built: weekly stage 2 runs on
  demand only (no unattended paid call); drafts do not fetch the cited pages
  (URL and title only); `third_party` has no directory/portal classification;
  open tasks whose condition went away are not closed automatically; no export.

- Prompt Research outside US English: LLM Mentions has ChatGPT prompt data
  only for US English, so trackers in other markets read Google "People also
  ask" questions (organic live SERP, `people_also_ask_click_depth: 2`) for the
  tracker's location and language. Same relevance filter, cache and billing;
  about $0.005 per keyword for the SERP read instead of the ~$0.20 LLM
  Mentions search. Spec: `docs/maintainers/specs/fork-prompt-research-markets.md`.
- Report schedules: `report_schedules` (weekly/monthly, hour UTC; monthly
  day 29-31 runs on the last day of shorter months). The 5-minute cron
  (`src/server.ts`) finds due schedules, emits a `report.due` event through
  `deliverReportDue()` (`src/server/features/report-schedules/deliverReportDue.ts`)
  and moves `next_run_at` on from now (missed slots are not backfilled).
  Delivery today stores the event as a `report_schedule_runs` row that agents
  poll with MCP `list_due_reports`; `save_report` takes an optional
  `scheduleId` (checked against the project), sets the schedule's
  `last_report_id` and closes its oldest open run. Signed org webhooks
  (Spec 8) plug into `deliverReportDue()` for `delivery = "webhook"`.
  UI: sections "Schedule" and "Branding" on Reports → Templates. MCP tools
  `list_report_schedules`, `save_report_schedule`, `list_due_reports`.
- Report branding per organization (`report_branding`): logo (PNG/SVG, at
  most 200 KB, R2 key `report-branding/<orgId>/logo`, served by
  `/api/fork/report-logo` to members or with `?token=<share token>`, only
  ever embedded as `<img>`) and a brand color (hex, at least 3:1 against
  white). Shown above the in-app report frame and on the share page.
- PDF export: `GET /api/fork/reports/<id>/pdf` (member of the owning org, or
  `?token=<share token>`; otherwise 404). Renders through Gotenberg when
  `GOTENBERG_URL` is set, else 404 with a hint to print. Standalone:
  `docker compose -f compose.yaml -f compose.pdf.yaml up -d` adds the
  container (JavaScript off, Chromium limited to the uploaded file) and passes
  `GOTENBERG_URL` through `init`.
- Alerts and webhooks: signed webhooks per organization (Settings →
  Organization, admins/owners only, never via MCP). https only, SSRF-checked
  with `normalizeAndValidateStartUrl` on save and again before every send,
  sent through `publicFetch` without following redirects. The signing secret
  is shown once and stored encrypted with `BETTER_AUTH_SECRET` (HMAC needs it
  at send time, so a hash cannot work). Headers: `X-OpenSEO-Event-Id`,
  `X-OpenSEO-Timestamp`, `X-OpenSEO-Signature` = hex HMAC-SHA256 of
  `${timestamp}.${body}`; receivers reject timestamps older than 5 minutes
  (`verifyWebhook` in `src/server/features/alerts/webhookSignature.ts` is the
  reference). Per project one `alert_rules` row per kind (`ai_visibility_drop`,
  `competitor_gain`, `rank_drop`, `gsc_drop`, `ai_crawler_spike`); the
  5-minute cron evaluates due rules (instant = hourly, daily, weekly) on
  stored data (GSC via its free API), writes `alert_events` deduped per data
  point, queues `digest.weekly` per project (last week's events + KPIs) for
  orgs subscribed to it, and delivers with backoff (1 m, 5 m, 30 m, 2 h,
  12 h, then gives up). Delivery is at-least-once: dedupe on `event_id`. Before
  each send the event's project is re-checked against the webhook's org.
  New kinds: add to `src/shared/fork-alerts.ts` and `alertEvaluators.ts`.
  UI: Alerts card on project Settings → Integrations (on/off per kind;
  thresholds and cadence via MCP `save_alert_rule`).
- Brand memory: project-context custom sections `custom:brand-voice`,
  `custom:brand-rules`, `custom:brand-visual` (written with the existing
  context tools, 4,000 characters each) plus `brand_memory_notes` that agents
  propose and a person accepts or rejects on the project Context page. MCP
  tools `list_alert_rules`, `save_alert_rule`, `list_alert_events`,
  `get_brand_memory` (sections + accepted notes only),
  `propose_brand_memory_note`.

- Portal gateway: `POST /api/fork/v1/tools/{name}` runs one MCP tool for the
  Webwavers portal's BFF. Body = the tool's arguments, response = its
  `structuredContent` as JSON, errors as `{ error, error_description }` with
  status. Auth is the same org-bound `oseo_` API key as `/mcp`, checked by
  the same function (`authenticateMcpApiKey`). Only an allowlist of tools
  (`src/server/mcp/fork-portal-gateway.ts`) is reachable; nothing destructive
  except `save_keywords` and `update_project_context`, enforced when the
  module loads. New read tools: `get_dashboard`, `get_audit_summary`,
  `list_local_trackers`, `get_local_tracker`, `get_persona_coverage`,
  `get_ai_sentiment_summary` (own brand by prompt topic × engine and by
  week). Spec: `docs/maintainers/specs/fork-portal-gateway.md`.

Fork-only files (no upstream conflicts):

- `src/server/lib/bingClient.ts`
- `src/server/features/bing/*`
- `src/serverFunctions/bing.ts`
- `src/server/mcp/tools/get-bing-performance.ts`, `get-bing-backlinks.ts`
- `src/client/features/bing/*`
- `src/routes/_app/p/$projectId/bing.tsx`
- `drizzle/sqlite/9000_fork_bing_connections.sql`
- `src/server/lib/clarityClient.ts`, `src/server/features/clarity/*`,
  `src/serverFunctions/clarity.ts`, `src/server/mcp/tools/get-clarity-insights.ts`,
  `src/client/features/clarity/*`, `src/routes/_app/p/$projectId/clarity.tsx`,
  `drizzle/sqlite/9001_fork_clarity.sql`
- `src/serverFunctions/ga4Events.ts`, `src/client/features/ga4-events/*`,
  `src/routes/_app/p/$projectId/ga4-events.tsx`,
  `src/server/features/ga4/services/Ga4EventsReport.test.ts`
- `src/server/features/ga4/fork/*`, `src/serverFunctions/aiReferrals.ts`,
  `src/client/features/ai-referrals/*`, `src/routes/_app/p/$projectId/ai-referrals.tsx`
- `src/server/features/server-logs/*`, `src/serverFunctions/serverLogs.ts`,
  `src/server/mcp/tools/get-server-log-stats.ts`, `src/client/features/server-logs/*`,
  `src/routes/_app/p/$projectId/server-logs.tsx`, `src/routes/api/fork/server-logs.ts`,
  `scripts/fork/server-logs.py`, `drizzle/sqlite/9002_fork_server_logs.sql`
- `src/server/features/personas/*`, `src/serverFunctions/personas.ts`,
  `src/types/schemas/personas.ts`, `src/client/features/personas/*`,
  `src/server/mcp/tools/fork-personas.ts`, `drizzle/sqlite/9003_fork_personas.sql`
- `src/server/features/ai-visibility/fork/*`, `src/shared/ai-sentiment.ts`,
  `src/client/features/ai-visibility/fork/*`, `drizzle/sqlite/9004_fork_sentiment.sql`
- `src/server/features/ai-visibility/fork/*`, `src/serverFunctions/factCheck.ts`,
  `src/shared/fact-check.ts`, `src/server/mcp/tools/fork-fact-check.ts`,
  `src/client/features/ai-visibility/fork/*`,
  `src/routes/_app/p/$projectId/ai-visibility/fact-check.tsx`,
  `drizzle/sqlite/9006_fork_fact_check.sql`
- `src/server/features/report-schedules/*`, `src/serverFunctions/reportSchedules.ts`,
  `src/server/mcp/tools/fork-report-schedules.ts`,
  `src/client/features/reports/ForkReportSchedules.tsx`,
  `src/routes/api/fork/reports.$id.pdf.ts`, `src/routes/api/fork/report-logo.ts`,
  `drizzle/sqlite/9007_fork_report_schedules.sql`, `deploy/standalone/compose.pdf.yaml`
- `src/server/features/alerts/*`, `src/server/features/brand-memory/*`,
  `src/shared/fork-alerts.ts`, `src/serverFunctions/forkAlerts.ts`,
  `src/server/mcp/tools/fork-alerts-brand-memory.ts`, `src/client/features/alerts/*`,
  `drizzle/sqlite/9008_fork_alerts.sql`
- `src/server/features/aeo-tasks/*`, `src/serverFunctions/aeoTasks.ts`,
  `src/shared/aeo-tasks.ts`, `src/server/mcp/tools/fork-aeo-tasks.ts`,
  `src/client/features/aeo-tasks/*`,
  `src/routes/_app/p/$projectId/ai-visibility/tasks.tsx`,
  `drizzle/sqlite/9005_fork_aeo_tasks.sql`
- `src/routes/api/fork/v1.tools.$name.ts`, `src/server/mcp/fork-portal-gateway.ts`
  (+ test), `src/server/mcp/tools/fork-portal.ts` (+ test),
  `src/server/features/ai-visibility/fork/sentimentSummary.ts`,
  `docs/maintainers/specs/fork-portal-gateway.md`
- `.github/workflows/fork-image.yml`, `FORK.md`
- `src/server/lib/dataforseo/fork-serp-questions.ts` (+ test),
  `src/server/features/ai-visibility/fork/promptResearchSerp.ts`,
  `src/shared/fork-prompt-research.ts`, `docs/maintainers/specs/fork-*.md`

Small edits in upstream files (where merge conflicts can appear):

- `src/db/gsc.schema.ts`, `src/db/pg/gsc.schema.ts`: `bingConnections`,
  `clarityConnections`, `claritySnapshots`, `serverLogSources`,
  `serverLogDaily`, `projectPersonas`, `aiPromptMeta`, `aiPromptTags`,
  `aiPromptTagAssignments` appended (plus an `aiPrompts` import)
- `src/db/schema.ts`: the fork tables in the export list
  `serverLogDaily` appended
- `src/db/schema.ts`: the fork tables in the export list
- `src/db/ai-visibility.schema.ts`, `src/db/pg/ai-visibility.schema.ts`:
  `projectFacts`, `aiFactFindings`, `aiTrackerFactCheck` appended
- `src/server/workflows/AiVisibilityWorkflow.ts`: `fact-check` step after
  `finalize`; `AiVisibilityWorkflow.test.ts` mocks it
- `src/server/features/ai-visibility/services/aiVisibilityCost.ts`,
  `src/shared/ai-visibility.ts` (`AiCostEstimate.factCheckCostUsd`),
  `src/client/features/ai-visibility/TrackingCostReview.tsx`: fact check cost line
- `src/server.ts`: Clarity snapshot call in the daily cron branch
- `src/db/reports.schema.ts`, `src/db/pg/reports.schema.ts`: `reportSchedules`,
  `reportScheduleRuns`, `reportBranding` appended (Postgres mirror kept for
  `schema-parity.test.ts`)
- `src/server/mcp/tools/report-tools.ts`: `scheduleId` on `save_report`
  (+ one test in `report-tools.test.ts`)
- `src/server/features/reports/sharePage.tsx`: logo and brand color in the
  header (+ a branding mock in `sharePage.test.ts`)
- `src/client/features/reports/ReportViewer.tsx`: `ReportBrandingBar` above the frame
- `src/routes/_app/p/$projectId/reports/templates.tsx`: the two fork sections
- `src/env.d.ts`, `scripts/celld/runtime/configure.mjs`: `GOTENBERG_URL`
- `src/server.ts`: Clarity snapshot call in the daily cron branch, report
  schedule call in the 5-minute branch
  `serverLogDaily`, `orgWebhooks`, `orgWebhookEvents`, `alertRules`,
  `alertEvents`, `brandMemoryNotes` appended
- `src/db/schema.ts`: the three fork tables in the export list
- `src/server.ts`: Clarity snapshot call in the daily cron branch,
  `AlertService.runTick()` in the 5-minute branch
- `src/server/mcp/server.ts`: import + `register(...)` per fork tool
- `src/server/lib/setup-status.ts`: `checkBing()`, `checkClarity()`, `checkServerLogs()`
- `src/client/navigation/items.ts`, `src/client/features/dashboard/DashboardPage.tsx`,
  `src/routes/_app/p/$projectId/settings/integrations.tsx`: one entry each
- `src/routeTree.gen.ts`: regenerated by the build
- `src/server/features/ga4/services/Ga4ReportDefinitions.ts`,
  `Ga4ReportingService.ts`, `Ga4ReportEnhancements.ts`: `events` report kind
- `src/server/mcp/tools/google-analytics-tools.ts`: `getGoogleAnalyticsEventsTool`
- `src/server/everyapp/tools.test.ts`: tool count +9
- Personas: `ai-visibility/repositories/aiVisibilityConfigurationRepository.ts`
  (`replaced` on `ConfigurationRows`, `copyPromptMeta` in `writeConfiguration`),
  `ai-visibility/services/aiVisibilityConfiguration.ts` (`applyPrompts` records
  old → new prompt ID), `ai-visibility/services/aiVisibilityResults.ts` (meta
  filter in `loadAiResultSet`), `src/types/schemas/ai-visibility.ts`
  (`...promptMetaFilterShape` in `aiResultsSchema`),
  `src/client/features/ai-visibility/PromptList.tsx` (filter bar + meta table),
  `src/routes/_app/p/$projectId/context.tsx` (`PersonasSection`)
- `src/server/everyapp/tools.test.ts`: tool count +8
  `Ga4ReportingService.ts`, `Ga4ReportEnhancements.ts`: `events` report kind;
  `Ga4ReportDefinitions.ts`, `Ga4ReportingService.ts`: `ai_referrals` report kind
- `src/server/mcp/tools/google-analytics-tools.ts`: `getGoogleAnalyticsEventsTool`,
  `getGoogleAnalyticsAiReferralsTool`
- `src/server/everyapp/tools.test.ts`: tool count +6
- `src/server/everyapp/tools.test.ts`: tool count +8
- `src/server/everyapp/tools.test.ts`: tool count +10
- `src/routes/_app/settings/organization.tsx` (`WebhookSettings`),
  `src/routes/_app/p/$projectId/context.tsx` (`BrandMemoryNotesCard`)
- `src/client/features/backlinks/BacklinksPage.tsx`: `BingBacklinksCard` above the results
- Sentiment: `aiMatchSentiment`, `aiTrackerForkSettings` appended to both
  `gsc.schema.ts` files and the `src/db/schema.ts` export list;
  `src/server/workflows/AiVisibilityWorkflow.ts` (step after settle) and its
  test (mock of the step);
  `AiVisibilityRepository.ts` `getEvidence` (left join);
  `aiVisibilityResults.ts` (`sentiment` on brands, filter);
  `src/types/schemas/ai-visibility.ts` (`sentiment` filter);
  `src/shared/ai-visibility.ts` (`AiBrandResult.sentiment`,
  `AiCostEstimate.sentimentCostUsd`); `aiVisibilityCost.ts` (one field);
  `src/server/mcp/tools/ai-visibility-output-schemas.ts` (two fields);
  `TrackingCostReview.tsx`, `PromptInventory.tsx`, `PromptList.tsx`,
  `PromptAnalysis.tsx` (one entry each)

- `src/server/lib/dataforseo/client.ts`: `aiSearch.serpQuestions` entry and a
  file-level `max-lines` disable (the entry pushes it past 400)
- `src/server/features/ai-visibility/services/aiPromptResearch.ts`: tracker
  market instead of the US constants, `loadSerpResearch` branch in
  `loadPrompts`, "ChatGPT or Google" in the relevance prompt
- `src/client/features/ai-visibility/PromptResearchPage.tsx`: market-aware cost note
- `src/server/mcp/tools/ai-visibility-tools.ts`, `src/server/features/sam/openseo-fact-sheet.md`:
  one sentence each on non-US markets
- AEO tasks: `aeoTasks`, `aeoTaskEvidence`, `aeoTaskDrafts` appended to both
  `gsc.schema.ts` files and the `src/db/schema.ts` export list;
  `AiVisibilityWorkflow.ts` (step `fork-aeo-tasks` at the end) and its test
  (mock); `src/server.ts` (daily cron call); `src/server/mcp/server.ts`
  (4 registers); `src/client/navigation/items.ts` (one entry);
  `src/server/everyapp/tools.test.ts` (tool count +4, now 100)

- Portal gateway: `src/server/mcp/api-key-auth.ts` (key check moved into
  `authenticateMcpApiKey`, `handleMcpApiKeyRequest` calls it);
  `src/server/mcp/server.ts` (6 registers); `src/server/everyapp/tools.test.ts`
  (tool count +6, now 115); `/* eslint-disable max-lines */` with a fork note
  at the top of `src/server/mcp/server.ts`, `src/db/gsc.schema.ts` and
  `src/db/pg/gsc.schema.ts` (the fork additions push them past 400 lines)

## Migration

The SQLite migrations are hand-written and numbered `9000_…` to `9008_…` so it never
collides with an upstream name. D1/celld apply every file not yet applied, so
later upstream migrations (`0069_…`) still run. It is not in drizzle's
`meta/_journal.json`; do not run `pnpm db:generate` in the fork without
removing the fork tables from the diff afterwards. No Postgres migration: the
self-hosted standalone edition uses SQLite only.

If an upstream migration ever rebuilds `projects` (DROP TABLE), the cascade
deletes `bing_connections`/`clarity_*` rows: re-enter the keys (Clarity
history older than 3 days is then lost).

## Merging upstream

```bash
git remote add upstream https://github.com/every-app/open-seo.git  # once
git fetch upstream --tags
git merge upstream/main          # or a release tag, e.g. v0.1.28
# conflicts: keep both sides; for src/routeTree.gen.ts take upstream, then build
npx -y pnpm@10.30.1 install
npx -y pnpm@10.30.1 build && npx -y pnpm@10.30.1 lint && npx -y pnpm@10.30.1 test
git push                         # fork-image.yml publishes the new image
```

## Deploy (Proxmox CT 122, /opt/open-seo)

The standalone compose pulls `${OPENSEO_IMAGE}`. Set in `/opt/open-seo/.env`
(compose reads it from the directory):

```
OPENSEO_IMAGE=ghcr.io/dxnielhrf/open-seo-standalone:latest
```

then, in `/opt/open-seo/deploy/standalone`:

```bash
docker compose -f compose.yaml -f compose.lan.yaml pull runtime
docker compose -f compose.yaml -f compose.lan.yaml up -d
```

`compose.lan.yaml` (local, untracked) publishes the web port on the LAN for
the Cloudflare tunnel in CT 100. Without it, web binds to 127.0.0.1 only and
seo.harfert.org answers 502. The `init` service applies
migrations. Back out by removing the line (upstream image ignores the extra
table).

## Server log script on CT 122

- Script: `/opt/open-seo-logs/server-logs.py` (copy of `scripts/fork/server-logs.py`;
  update it with `curl` from the fork after changes).
- Timer: `openseo-server-logs.timer`, daily 02:30, posts the last 7 days to
  `http://127.0.0.1:3001/api/fork/server-logs`. Token in `/etc/open-seo-logs.env`
  (mode 600). Run now: `systemctl start openseo-server-logs.service`, log:
  `journalctl -u openseo-server-logs.service`.
- SSH: host alias `kas-logs` in `/root/.ssh/config`, key `/root/.ssh/kas_logs`.
  On KAS the key is restricted (`restrict,command=…`) to `cat` of
  `/www/htdocs/w0222de1/logs/access_log_vertion_de_YYYY-MM-DD.gz`.
