# Fork: open-seo-vertion

Fork of https://github.com/every-app/open-seo with three additions: native
Bing Webmaster Tools and Microsoft Clarity integrations, and a report of all
GA4 events (not only key events). Everything else follows upstream.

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
- `src/server/features/server-logs/*`, `src/serverFunctions/serverLogs.ts`,
  `src/server/mcp/tools/get-server-log-stats.ts`, `src/client/features/server-logs/*`,
  `src/routes/_app/p/$projectId/server-logs.tsx`, `src/routes/api/fork/server-logs.ts`,
  `scripts/fork/server-logs.py`, `drizzle/sqlite/9002_fork_server_logs.sql`
- `src/server/features/alerts/*`, `src/server/features/brand-memory/*`,
  `src/shared/fork-alerts.ts`, `src/serverFunctions/forkAlerts.ts`,
  `src/server/mcp/tools/fork-alerts-brand-memory.ts`, `src/client/features/alerts/*`,
  `drizzle/sqlite/9008_fork_alerts.sql`
- `.github/workflows/fork-image.yml`, `FORK.md`

Small edits in upstream files (where merge conflicts can appear):

- `src/db/gsc.schema.ts`, `src/db/pg/gsc.schema.ts`: `bingConnections`,
  `clarityConnections`, `claritySnapshots`, `serverLogSources`,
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
- `src/server/everyapp/tools.test.ts`: tool count +10
- `src/routes/_app/settings/organization.tsx` (`WebhookSettings`),
  `src/routes/_app/p/$projectId/context.tsx` (`BrandMemoryNotesCard`)
- `src/client/features/backlinks/BacklinksPage.tsx`: `BingBacklinksCard` above the results

## Migration

The SQLite migrations are hand-written and numbered `9000_…` to `9002_…` and `9008_…` so it never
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
