# Fork-Spec 10: Portal-Gateway

## Status

Gebaut auf `edip/portal-gateway` (von `edip/preview-all`), wartet auf Freigabe von Daniel. Aufwand S.

## Zweck

Das Webwavers-Kundenportal (app-v4) liest die Sichtbarkeits-Seiten über seinen BFF aus OpenSEO. Der BFF soll dafür kein MCP sprechen müssen. Er schickt je Aufruf ein Tool und seine Argumente als JSON und bekommt das strukturierte Ergebnis als JSON zurück.

## Ist-Stand vorher

- Alle Daten sind über MCP-Tools erreichbar, aber nur per JSON-RPC an `/mcp` (Initialize, Tool-Aufruf, SSE oder JSON-Antwort).
- Einige Server-Funktionen der App hatten kein Tool: Dashboard, Audit-Zusammenfassung, Local-Tracker-Liste und -Detail, Persona-Abdeckung. Für Sentiment je Thema und Engine gab es keine Aggregation.
- Audit-Historie und Rank-Matrix gab es schon als Tool: `list_site_audits` und `get_rank_history` (Positionen je Keyword über die letzten bis zu 26 Checks). Dafür kommt kein neues Tool dazu.

## Umsetzung

- Route `POST /api/fork/v1/tools/{name}` (`src/routes/api/fork/v1.tools.$name.ts`), Body = Tool-Argumente als JSON-Objekt. Die Logik liegt in `src/server/mcp/fork-portal-gateway.ts` und lädt den MCP-Stack erst beim ersten Aufruf.
- **Anmeldung:** derselbe `oseo_`-Key wie bei `/mcp`, als `x-api-key` oder `Authorization: Bearer`. Die Prüfung ist dieselbe Funktion (`authenticateMcpApiKey` in `src/server/mcp/api-key-auth.ts`, aus `handleMcpApiKeyRequest` herausgelöst): Key gültig, Rate-Limit, Nutzer vorhanden, Key an eine Organisation gebunden und Mitgliedschaft dort noch aktiv. Der Key wird nie zur Sitzung.
- **Ausführung:** das gleichnamige Tool aus `registerOpenSeoTools`, Argumente gegen sein eigenes `inputSchema` geprüft, Aufruf über `instrumentMcpToolHandler` wie bei MCP und Every App. Projekt-Tools prüfen das Projekt gegen die Organisation des Keys über `withMcpProjectAuth`.
- **Antwort:** `structuredContent` des Tools als JSON, bei Tools ohne strukturiertes Ergebnis `{ text }`. Fehler als `{ error, error_description }`: 400 falsche Argumente, 401 ohne oder mit ungültigem Key, 402 Guthaben, 403 fremdes Projekt oder entzogener Zugang, 404 Tool nicht freigegeben oder Objekt fehlt, 409 Konflikt, 422 Tool meldet einen Fehler, 429 Rate-Limit, 503 Datenanbieter nicht erreichbar, sonst 500 ohne Details.
- **Allowlist:** nur die Tools, die die Sichtbarkeits-Seiten und ihre Aktionen im Portal brauchen (Liste in `fork-portal-gateway.ts`). Nichts Destruktives außer `save_keywords` und `update_project_context`, die im Portal genau die Aktionen „Keywords speichern“ und „Kontext bearbeiten“ sind. Ein umbenanntes Upstream-Tool oder ein neues destruktives Tool in der Liste lässt das Modul beim Laden scheitern, also schon in den Tests.

## Neue Lese-Tools (`src/server/mcp/tools/fork-portal.ts`)

- `get_dashboard`: neuestes Audit mit Top-Problemen, Top 100 Search-Console-Anfragen der letzten 28 Tage, neue Anfragen dieser Woche. Backlink-Teile des Dashboards fehlen bewusst, weil sie DataForSEO kosten; dafür gibt es `get_backlinks_overview`.
- `get_audit_summary`: Zusammenfassung eines Audits (Standard: neuestes).
- `list_local_trackers`, `get_local_tracker`: Local-Tracker und ein Tracker mit Keywords, Checks und Scan-Zusammenfassungen. `get_local_tracker` schließt wie die App einen hängengebliebenen Check ab und ist darum nicht als nur lesend markiert.
- `get_persona_coverage`: Personas und Phasen ohne Prompts, Anteil Marken-Prompts.
- `get_ai_sentiment_summary`: bewertete Nennungen der eigenen Marke je Prompt-Thema (`ai_prompts.topic`) und Engine sowie je Woche (Montag, UTC), Standard 12 Wochen. Gezählt wird pro Tag in SQL, die Woche wird im Code gebildet, weil Wochenfunktionen in SQLite und Postgres verschieden sind.

Alle sind kostenlos und stehen auch Agenten per MCP zur Verfügung.

## Kosten je Lauf

Das Gateway kostet nichts. Kostenpflichtige Tools behalten ihre eigene Kosten- und Guthabenprüfung (`maxCostUsd`, Credits).

## Mandantentrennung

- Der Key bestimmt die Organisation, nie die Anfrage.
- Jede Projekt-ID wird gegen diese Organisation geprüft, ein fremdes Projekt ergibt 403.
- Die neue Sentiment-Abfrage filtert auf `project_id` in `ai_match_sentiment` und `ai_runs`.

## Tests

- Gateway: strukturiertes Ergebnis als JSON, nicht freigegebenes Tool ergibt 404 ohne Key-Prüfung, ohne Key 401, fremdes Projekt 403, falsche Argumente 400.
- Sentiment: Zählung je Thema, Engine und Woche gegen echtes SQLite; Wettbewerber und Läufe außerhalb des Zeitraums zählen nicht.

## Offene Fragen

- Daniel: Ist die Route so in Ordnung, oder soll der BFF direkt `/mcp` sprechen (Plan, Frage 3)?
- Im Standalone-Modus `password` gelten API-Keys wie im Hosted-Modus. Ob dort eine Organisation je Kunde mit eigenem Key geht, ist weiter offen (Plan, Risiko 2).
- `update_project_context` kann auch Abschnitte, Wettbewerber und Key Pages entfernen. Soll das Gateway Entfernen-Operationen ablehnen, damit „nichts löschen“ technisch gilt?
- Für „Befund-Status setzen“ (Fact Check), „Notiz annehmen/ablehnen“ (Markengedächtnis) und den Integrationsstatus gibt es kein MCP-Tool. Bauen oder über eine andere Route lösen?
