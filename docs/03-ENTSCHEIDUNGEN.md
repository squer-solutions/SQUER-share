# Entscheidungen

> **Status:** Gültig · Stand 04.12.2026 · Einzige Liste der Entscheidungen und offenen Punkte von SQUER Share.

## Offen

| Nr. | Frage | Vorschlag | Bis dahin |
|---|---|---|---|
| S-9 | Löschen von Artefakten und Freigaben (DSGVO) | Löschen per Knopf durch `share_admin` mit Protokoll; Aufrufe nach 24 Monaten löschen | nur Archivieren; es wird nichts gelöscht |
| S-10 | Domain | `share.squer.io` | Standard-Hostname der Static Web App |
| S-11 | External-ID-Mandant: Name, Branding, ob als Bicep-Ressource | Name `squershare`, SQUER-Logo im Anmeldedialog, als Bicep | nicht angelegt |
| S-12 | Artefakte aus mehreren Dateien (HTML mit eigenen Bildern oder Skripten) | Upload als ZIP, Auslieferung unter `/api/content/{ticket}/…` | nur Einzeldateien; Claude-Artefakte sind meist eine Datei |
| S-13 | Sollen alle `share_admin` alle Artefakte sehen? | ja, mit „angelegt von“ und „geändert von“ | so gebaut |
| S-14 | Hinweis an die einladende Person beim ersten Aufruf oder vor Ablauf | später, per Mail an die einladende Person | kein Hinweis |

## Entschieden

| Nr. | Entscheidung | Quelle |
|---|---|---|
| S-1 | Eigener Bereich, getrennt vom SQUER Board: eigenes Repository, eigene CI/CD, eigene Ressourcengruppe `SQUER_SHARE`, eigene Identitäten. Keine Verbindung zu Daten oder Rechten des Boards | Johannes, 04.12.2026 |
| S-2 | Externe melden sich über **Microsoft Entra External ID** mit E-Mail und Einmalcode an, in einem eigenen Mandanten. Sie sind keine Gäste im SQUER-Mandanten. Self-Service-Registrierung ist erlaubt, weil Externe nur sehen, was ihrer verifizierten Adresse freigegeben ist | Vorschlag, umgesetzt; von Johannes zu bestätigen |
| S-3 | Eigener Upload- und Verwaltungsbereich für Mitarbeitende unter `/admin`, Anmeldung über den SQUER-Mandanten, Recht über die App-Rolle `Share.Admin` | Johannes, 04.12.2026 |
| S-4 | Freigaben je E-Mail-Adresse mit Ablauf (7/30/90 Tage oder Datum) oder unbefristet, im Verwaltungsbereich änderbar; Widerruf wirkt sofort und endgültig | Johannes, 04.12.2026 |
| S-5 | Einladungen gehen über die Plattform aus dem Verwaltungsbereich **aus dem persönlichen Postfach der angemeldeten Person**: Microsoft Graph mit delegiertem `Mail.Send` im Browser, nach Sicht auf den exakten Text. Die API hat kein Mailrecht und protokolliert nur, wer wann eingeladen hat | Johannes, 04.12.2026 |
| S-6 | Daten in Azure Table Storage, Dateien in Blob Storage mit Versionierung, statt PostgreSQL: kein Server, Kosten nahe null, Zugriff nur mit verwalteter Identität | Vorschlag, umgesetzt |
| S-7 | Artefakte werden über den eigenen Hostnamen der Function App ausgeliefert (Content-Host), mit einem 10 Minuten gültigen Ticket, das bei jeder Auslieferung die Freigabe erneut prüft. HTML und SVG laufen in einer CSP-Sandbox ohne `allow-same-origin` und ohne ausgehende Verbindungen. Folge: Claude-Artefakte, die Daten nachladen oder Funktionen von claude.ai nutzen, funktionieren nicht; statische und interaktive Seiten mit Skripten von den üblichen CDNs schon | Vorschlag, umgesetzt |
| S-8 | Erlaubte Dateitypen: HTML, PDF, PNG, JPG, SVG, WebP; höchstens 25 MB | Vorschlag, umgesetzt |
