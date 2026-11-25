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
- `src/server/features/report-schedules/*`, `src/serverFunctions/reportSchedules.ts`,
  `src/server/mcp/tools/fork-report-schedules.ts`,
  `src/client/features/reports/ForkReportSchedules.tsx`,
  `src/routes/api/fork/reports.$id.pdf.ts`, `src/routes/api/fork/report-logo.ts`,
  `drizzle/sqlite/9007_fork_report_schedules.sql`, `deploy/standalone/compose.pdf.yaml`
- `.github/workflows/fork-image.yml`, `FORK.md`

Small edits in upstream files (where merge conflicts can appear):

- `src/db/gsc.schema.ts`, `src/db/pg/gsc.schema.ts`: `bingConnections`,
  `clarityConnections`, `claritySnapshots`, `serverLogSources`,
  `serverLogDaily` appended
- `src/db/schema.ts`: the fork tables in the export list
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
- `src/server/mcp/server.ts`: import + `register(...)` per fork tool
- `src/server/lib/setup-status.ts`: `checkBing()`, `checkClarity()`, `checkServerLogs()`
- `src/client/navigation/items.ts`, `src/client/features/dashboard/DashboardPage.tsx`,
  `src/routes/_app/p/$projectId/settings/integrations.tsx`: one entry each
- `src/routeTree.gen.ts`: regenerated by the build
- `src/server/features/ga4/services/Ga4ReportDefinitions.ts`,
  `Ga4ReportingService.ts`, `Ga4ReportEnhancements.ts`: `events` report kind
- `src/server/mcp/tools/google-analytics-tools.ts`: `getGoogleAnalyticsEventsTool`
- `src/server/everyapp/tools.test.ts`: tool count +8
- `src/client/features/backlinks/BacklinksPage.tsx`: `BingBacklinksCard` above the results

## Migration

The SQLite migrations are hand-written and numbered `9000_…` and up (`9007_…`
for report schedules) so they never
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
