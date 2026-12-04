# Entscheidungen

> **Status:** Gültig · Stand 04.12.2026 · Einzige Liste der Entscheidungen und offenen Punkte von SQUER Share.

## Offen

| Nr. | Frage | Vorschlag | Bis dahin |
|---|---|---|---|
| S-9 | Löschen von Artefakten und Freigaben (DSGVO) | Löschen per Knopf durch `share_admin` mit Protokoll; Aufrufe nach 24 Monaten löschen | nur Archivieren; es wird nichts gelöscht |
| S-12 | Artefakte aus mehreren Dateien (HTML mit eigenen Bildern oder Skripten) | Upload als ZIP je Fassung, Auslieferung unter `/api/content/{ticket}/…` | nur Einzeldateien je Fassung; Claude-Artefakte sind meist eine Datei |
| S-13 | Sollen alle `share_admin` alle Artefakte sehen? | ja, mit „angelegt von“ und „geändert von“ | so gebaut |
| S-14 | Hinweis an die einladende Person beim ersten Aufruf oder vor Ablauf | später, per Mail an die einladende Person | kein Hinweis |
| S-19 | Lizenz der Schrift Museo Sans für das öffentliche Portal | Lizenz prüfen; sonst Ersatzschrift | Museo Sans eingebunden |

## Entschieden

| Nr. | Entscheidung | Quelle |
|---|---|---|
| S-1 | Eigener Bereich, getrennt vom SQUER Board: eigenes Repository, eigene CI/CD, eigene Ressourcengruppe `SQUER_SHARE`, eigene Identitäten. Keine Verbindung zu Daten oder Rechten des Boards | Johannes, 04.12.2026 |
| S-2 | Externe melden sich über **Microsoft Entra External ID** mit E-Mail und Einmalcode an, in einem eigenen Mandanten. Sie sind keine Gäste im SQUER-Mandanten. **Keine Selbstregistrierung:** Ein Konto entsteht nur, wenn eine interne Person die Adresse einlädt; die API legt es dabei im External-ID-Mandanten an, falls es noch nicht existiert. Sie meldet sich dafür ohne Secret an (verwaltete Identität `id-share` → föderierte Anmeldung an der App „SQUER Share Gastkonten“, Anwendungsrecht `User.ReadWrite.All` nur im External-ID-Mandanten). Scheitert das Anlegen, wird nichts freigegeben | Johannes, 04.12.2026 |
| S-3 | Eigener Upload- und Verwaltungsbereich für Mitarbeitende unter `/admin`, Anmeldung über den SQUER-Mandanten, Recht über die App-Rolle `Share.Admin` | Johannes, 04.12.2026 |
| S-4 | Freigaben je E-Mail-Adresse mit Ablauf (7/30/90 Tage oder Datum) oder unbefristet, im Verwaltungsbereich änderbar; Widerruf wirkt sofort und endgültig | Johannes, 04.12.2026 |
| S-5 | Einladungen gehen über die Plattform aus dem Verwaltungsbereich **aus dem persönlichen Postfach der angemeldeten Person**: Microsoft Graph mit delegiertem `Mail.Send` im Browser, nach Sicht auf den exakten Text. Die API hat kein Mailrecht und protokolliert nur, wer wann eingeladen hat | Johannes, 04.12.2026 |
| S-6 | Daten in Azure Table Storage, Dateien in Blob Storage mit Versionierung, statt PostgreSQL: kein Server, Kosten nahe null, Zugriff nur mit verwalteter Identität | Vorschlag, umgesetzt |
| S-7 | Artefakte werden über den eigenen Hostnamen der Function App ausgeliefert (Content-Host), mit einem 10 Minuten gültigen Ticket, das bei jeder Auslieferung die Freigabe erneut prüft. HTML und SVG laufen in einer CSP-Sandbox ohne `allow-same-origin` und ohne ausgehende Verbindungen. Folge: Claude-Artefakte, die Daten nachladen oder Funktionen von claude.ai nutzen, funktionieren nicht; statische und interaktive Seiten mit Skripten von den üblichen CDNs schon | Vorschlag, umgesetzt |
| S-8 | Erlaubte Dateitypen: HTML, PDF, PNG, JPG, SVG, WebP; höchstens 25 MB je Datei | Vorschlag, umgesetzt |
| S-15 | Artefakte werden auf Deutsch und Englisch, für Handy und Desktop hochgeladen: bis zu vier Fassungen je Artefakt, dazu Titel und Beschreibung optional auf Englisch. Die Sprache wählt der Empfänger beim Öffnen, wenn es beide gibt; Desktop oder Handy ergibt sich aus seinem Bildschirm (Handy bis 640 px) und ist nicht wählbar. Ersatzreihenfolge: gleiche Sprache vor gleicher Ansicht. Der Aufruf protokolliert die Fassung | Johannes, 04.12.2026; Ersatzreihenfolge und Grenze 640 px Vorschlag |
| S-20 | Artefakte öffnen sich in einem neuen Fenster, ganzseitig, nicht eingebettet in die Oberfläche; sie behalten ihr eigenes Design aus Claude. Nur eine Handy-Fassung auf großem Bildschirm (wenn es keine Desktop-Fassung gibt) bleibt im Rahmen in Handy-Breite | Johannes, 04.12.2026 |
| S-21 | Connector (MCP) für Mitarbeitende mit `Share.Admin`: Artefakte aus Claude anlegen, hochladen, ändern, archivieren, ansehen. Anmeldung mit dem eigenen SQUER-Konto über Entra ID; neue Empfänger werden in der Verwaltung eingeladen; „löschen“ heißt archivieren | Johannes, 04.12.2026 |
| S-22 | Claude-Skill `squer-share-export` erstellt die Fassungen DE/EN × Desktop/Handy aus einem Artefakt, prüft sie und lädt sie auf Wunsch über den Connector hoch. Zuerst lädt Johannes ihn nur für sich hoch; als Organisations-Skill später | Johannes, 04.12.2026 |
| S-23 | Freigaben sind auch über den Connector änderbar: Ablauf ändern (Tage, Datum, unbefristet) und widerrufen. Neue Freigaben entstehen weiter nur mit der Einladung aus der Verwaltung (S-16) | Johannes, 04.12.2026 |
| S-11 | External-ID-Mandant `squershare` (Anmeldung unter `squershare.ciamlogin.com`), Datenstandort Europa, Land AT, angelegt als Bicep-Ressource (`infra/external-id.bicep`); SQUER-Logo im Anmeldedialog direkt nach dem Anlegen | Johannes, 04.12.2026 |
| S-10 | Domain des Portals `share.squer.io` (CNAME auf den Standard-Hostnamen der Static Web App, Validierung per CNAME, Zertifikat von Azure) | Johannes, 04.12.2026 |
| S-24 | Eigene Domain auch für Content-Host und Connector statt des Hostnamens der Function App; Name und Umsetzung (Hostname-Bindung und Zertifikat der Flex-Function-App) folgen nach der ersten Auslieferung | Johannes, 04.12.2026 (Grundsatz); Umsetzung offen |
| S-16 | In der Verwaltung laden Interne nur ein: Mit dem Senden der Einladung wird freigegeben. Eine Freigabe ohne Mail gibt es nur, wenn der Versand scheitert; sie ist markiert und lässt sich erneut einladen. Externe werden von Hand nirgends angelegt; ihr Konto entsteht mit der ersten Einladung (S-2) | Johannes, 04.12.2026 |
| S-17 | Übersichten in der Verwaltung: „Externe“ (wer was sehen kann, mit Status, Ablauf, Aufrufen, Einladenden) und „Interne“ (wer was angelegt, geteilt und eingeladen hat) | Johannes, 04.12.2026 |
| S-18 | Oberfläche im SQUER-Design des SQUER Boards (Museo Sans, Logo, Farben, Navy-Kopfzeile; hell und dunkel nach Systemeinstellung). Die Schriftdateien sind dieselben wie im Board; ob die Lizenz eine zweite, öffentlich erreichbare Website abdeckt, ist zu bestätigen | Johannes, 04.12.2026; Lizenzfrage offen |
