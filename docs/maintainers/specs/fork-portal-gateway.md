# Fork-Spec 10: Portal-Gateway

## Status

Schritt 1 auf `edip/portal-gateway-basis` (von `main`): Route, Lese-Tools, Kontext bearbeiten ohne Entfernen. Schreib-Tools, kostenpflichtige Abfragen und die Fork-Funktionen aus `edip/preview-all` folgen in eigenen PRs. Aufwand S.

## Zweck

Das Webwavers-Kundenportal (app-v4) liest die Sichtbarkeits-Seiten über seinen BFF aus OpenSEO. Der BFF soll dafür kein MCP sprechen müssen. Er schickt je Aufruf ein Tool und seine Argumente als JSON und bekommt das strukturierte Ergebnis als JSON zurück.

## Ist-Stand vorher

- Alle Daten sind über MCP-Tools erreichbar, aber nur per JSON-RPC an `/mcp` (Initialize, Tool-Aufruf, SSE oder JSON-Antwort).
- Einige Server-Funktionen der App hatten kein Tool: Dashboard, Audit-Zusammenfassung, Local-Tracker-Liste und -Detail.
- Audit-Historie und Rank-Matrix gab es schon als Tool: `list_site_audits` und `get_rank_history` (Positionen je Keyword über die letzten bis zu 26 Checks). Dafür kommt kein neues Tool dazu.

## Umsetzung

- Route `POST /api/fork/v1/tools/{name}` (`src/routes/api/fork/v1.tools.$name.ts`), Body = Tool-Argumente als JSON-Objekt. Die Logik liegt in `src/server/mcp/fork-portal-gateway.ts` und lädt den MCP-Stack erst beim ersten Aufruf.
- **Anmeldung:** derselbe `oseo_`-Key wie bei `/mcp`, als `x-api-key` oder `Authorization: Bearer`. Die Prüfung ist dieselbe Funktion (`authenticateMcpApiKey` in `src/server/mcp/api-key-auth.ts`, aus `handleMcpApiKeyRequest` herausgelöst): Key gültig, Rate-Limit, Nutzer vorhanden, Key an eine Organisation gebunden und Mitgliedschaft dort noch aktiv. Der Key wird nie zur Sitzung.
- **Ausführung:** das gleichnamige Tool aus `registerOpenSeoTools`, Argumente gegen sein eigenes `inputSchema` geprüft, Aufruf über `instrumentMcpToolHandler` wie bei MCP und Every App. Projekt-Tools prüfen das Projekt gegen die Organisation des Keys über `withMcpProjectAuth`.
- **Antwort:** `structuredContent` des Tools als JSON, bei Tools ohne strukturiertes Ergebnis `{ text }`. Fehler als `{ error, error_description }`: 400 falsche Argumente, 401 ohne oder mit ungültigem Key, 402 Guthaben, 403 fremdes Projekt oder entzogener Zugang, 404 Tool nicht freigegeben oder Objekt fehlt, 409 Konflikt, 422 Tool meldet einen Fehler, 429 Rate-Limit, 503 Datenanbieter nicht erreichbar, sonst 500 ohne Details.
- **Allowlist:** nur Tools mit `readOnlyHint`, die die Sichtbarkeits-Seiten lesen (Liste in `fork-portal-gateway.ts`). Ausnahmen: `update_project_context` (Kontext bearbeiten) und `get_local_tracker` (schließt wie die App einen hängenden Check ab). Ein umbenanntes Upstream-Tool oder ein Tool ohne `readOnlyHint` in der Liste lässt das Modul beim Laden scheitern, also schon in den Tests.
- **Nichts entfernen:** Bei `update_project_context` lehnt das Gateway `deleteCustomSection`, `removeCompetitors`, `removeKeyPages`, `removeResearchLog` und das Leeren eines Abschnitts mit 403 `removal_blocked` ab, bevor das Tool läuft.

## Neue Lese-Tools (`src/server/mcp/tools/fork-portal.ts`)

- `get_dashboard`: neuestes Audit mit Top-Problemen, Top 100 Search-Console-Anfragen der letzten 28 Tage, neue Anfragen dieser Woche. Backlink-Teile des Dashboards fehlen bewusst, weil sie DataForSEO kosten; dafür gibt es `get_backlinks_overview`.
- `get_audit_summary`: Zusammenfassung eines Audits (Standard: neuestes).
- `list_local_trackers`, `get_local_tracker`: Local-Tracker und ein Tracker mit Keywords, Checks und Scan-Zusammenfassungen. `get_local_tracker` schließt wie die App einen hängengebliebenen Check ab und ist darum nicht als nur lesend markiert.

Alle sind kostenlos und stehen auch Agenten per MCP zur Verfügung.

## Kosten je Lauf

Das Gateway kostet nichts. Kostenpflichtige Tools behalten ihre eigene Kosten- und Guthabenprüfung (`maxCostUsd`, Credits).

## Mandantentrennung

- Der Key bestimmt die Organisation, nie die Anfrage.
- Jede Projekt-ID wird gegen diese Organisation geprüft, ein fremdes Projekt ergibt 403.

## Tests

- Gateway: strukturiertes Ergebnis als JSON, nicht freigegebenes Tool ergibt 404 ohne Key-Prüfung, ohne Key 401, fremdes Projekt 403, falsche Argumente 400.
- Kontext: jede Entfernen-Operation und das Leeren eines Abschnitts ergeben 403, Hinzufügen und Bearbeiten gehen durch.

## Offene Fragen

- Im Standalone-Modus `password` gelten API-Keys wie im Hosted-Modus. Ob dort eine Organisation je Kunde mit eigenem Key geht, ist weiter offen (Plan, Risiko 2).
