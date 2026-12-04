# Architektur

> **Status:** Gültig · Stand 04.12.2026 · Aufbau, Abläufe, Daten und Claude-Anbindung von SQUER Share.

## 1. Überblick

```
Externe ──(Mail + Einmalcode, Entra External ID)──┐
                                                  ▼
Mitarbeitende ──(SQUER-Mandant, App-Rolle)──▶ Static Web App  (Portal + /admin, Anmeldung, Routenrechte)
                                                  │ linked backend (nur über die SWA erreichbar)
                                                  ▼
                                             Function App  ── Table Storage (Artefakte, Freigaben, Aufrufe, Einladungen, Tickets)
                                                  │        └─ Blob Storage (Dateien, versioniert)
Neues Fenster ◀── Content-Host ─────────────────┤  /api/content/{ticket} unter dem eigenen Hostnamen der Function App
                                                  │
Claude (Connector) ──(Entra-Token, Share.Manage)─┘  /api/mcp, eigene Token-Prüfung

Mitarbeitende ──(MSAL im Browser, Mail.Send delegiert)──▶ Microsoft Graph /me/sendMail  (Einladung aus dem eigenen Postfach)
```

Alles liegt in einer eigenen Ressourcengruppe; es gibt keine Verbindung zum SQUER Board ([S-1](03-ENTSCHEIDUNGEN.md)).

## 2. Code

| Ordner | Inhalt |
|---|---|
| `api/src/domain` | reine Regeln: Rollen aus Claims, Gültigkeit von Freigaben, Wahl der Fassung (`variants.ts`), erlaubte Dateitypen, Header des Content-Hosts; `ports.ts` |
| `api/src/services` | `guest.ts` (Liste, Öffnen mit Wahl der Fassung, Ticket und Aufruf), `admin.ts` (Artefakte, Fassungen, Freigaben, Ablauf, Widerruf, Einladungsprotokoll, Vorschau), `overview.ts` (Externe, Interne), `content.ts` (Ticket → Datei) |
| `api/src/store` | `azureStore.ts` (Tables und Blob mit verwalteter Identität), `memoryStore.ts` (Tests, lokal) |
| `api/src/functions` | dünne HTTP-Routen; Eingaben per zod (`api/src/contracts`); `mcp.ts` Endpunkt für Claude |
| `api/src/mcp` | MCP-Server: `protocol.ts` (JSON-RPC, Streamable HTTP ohne Sitzung), `tools.ts` (Werkzeuge auf den Services der Verwaltung); Token-Prüfung in `api/src/platform/mcpToken.ts` und `api/src/domain/mcpAuth.ts` |
| `web/src` | React-Oberfläche; `pages/` Portal und Verwaltung, `pages/Opening.tsx` Fenster, in dem ein Artefakt öffnet, `lib/mail.ts` Versand über Graph, `i18n/` Texte DE/EN |
| `skill/squer-share-export` | Claude-Skill für den Export aus Claude in vier Fassungen, mit Prüfskript; `scripts/build-skill.sh` packt ihn als ZIP |
| `web/staticwebapp.config.template.json` | Anmeldung, Routenrechte, CSP; `scripts/render-swa-config.mjs` setzt die Werte beim Ausliefern |
| `web/demo/` | klickbare Demo: die echte Oberfläche mit den echten Services der API auf einem Speicher im Browser, ohne Netz; ersetzt nur Router, Mailversand und Portal-Adresse. Nie Teil des Produktiv-Builds |
| `infra/` | Bicep, `deploy.sh`, statische Prüfungen |

## 3. Abläufe

**Hochladen.** Eine Person mit `share_admin` legt ein Artefakt an, mit Titel und Beschreibung auf Deutsch und optional auf Englisch. Je Artefakt gibt es bis zu vier **Fassungen**: Deutsch oder Englisch, jeweils für Desktop oder Handy ([S-15](03-ENTSCHEIDUNGEN.md)). Jede Fassung ist eine eigene Datei, die sich einzeln ersetzen oder entfernen lässt. Den Dateityp bestimmt der Dateiname, nicht der Browser. Erstellt werden die Fassungen in Claude mit dem Skill `squer-share-export` (§5); dessen Dateien (`<kurzname>.de-desktop.html` usw.) lädt „Export aus Claude hochladen“ auf einmal hoch, die Fassung ergibt sich aus dem Namen. Alternativ lädt Claude sie über den Connector direkt hoch (§5).

**Einladen.** Eingeladen wird in einem Schritt ([S-16](03-ENTSCHEIDUNGEN.md)): E-Mail-Adresse und Zugriffsdauer eingeben (7, 30 oder 90 Tage, bis zu einem Datum oder unbefristet), dann zeigt die Verwaltung Betreff und Text auf Deutsch oder Englisch. Die Person ändert sie bei Bedarf und klickt auf „Freigeben und aus meinem Postfach senden“. Dann geschieht der Reihe nach:
1. Die API legt die Freigabe für die Adresse an.
2. Der Browser holt per MSAL ein Token mit `Mail.Send` (delegiert) für genau das angemeldete Konto und sendet über `POST /me/sendMail`. Die Mail liegt danach in den Gesendeten Elementen dieser Person.
3. Die API protokolliert die Einladung.

Scheitert der Versand, bleibt die Freigabe bestehen und ist als „freigegeben, Mail nicht gesendet“ markiert; „Erneut einladen“ wiederholt den Versand. Externe müssen **nirgends von Hand angelegt werden**: Beim Freigeben legt die API ihr Konto im External-ID-Mandanten an, falls es noch nicht existiert; selbst registrieren können sie sich nicht ([S-2](03-ENTSCHEIDUNGEN.md)). Scheitert das Anlegen, wird nichts freigegeben. Je Adresse und Artefakt gibt es höchstens eine aktive Freigabe; eine erneute Einladung derselben Adresse ändert nur den Ablauf. Der Ablauf lässt sich ändern, auch auf unbefristet. Ein Widerruf ist endgültig und wirkt sofort.

**Ansehen** ([S-20](03-ENTSCHEIDUNGEN.md)). Externe öffnen den Link `https://<portal>/a/<id>` aus der Einladung und melden sich mit E-Mail und Einmalcode an. Die Liste zeigt nur aktive Freigaben ihrer Adresse, mit Titel und Beschreibung in der Sprache ihrer Oberfläche; der Link aus der Einladung zeigt nur dieses Artefakt. Gibt es beide Sprachen, wählt die Person beim Öffnen „Auf Deutsch öffnen“ oder „Open in English“; sonst gibt es einen Knopf „Öffnen“. Das Artefakt öffnet sich **in einem neuen Fenster, ganzseitig**, nicht eingebettet in das Portal:
1. Der Klick öffnet `/a/<id>/oeffnen/<de|en>` in einem neuen Tab (synchron, damit kein Popup-Blocker eingreift).
2. Diese Seite schickt Sprache und Geräteart. Die Geräteart ergibt sich aus der Breite des neuen Fensters (Handy bis 640 px); die Person wählt sie nicht.
3. Die API wählt die Fassung: zuerst die genaue, dann dieselbe Sprache in der anderen Ansicht, dann die andere Sprache. Sie prüft die Freigabe, protokolliert den Aufruf mit der Fassung und gibt ein Ticket aus (10 Minuten gültig).
4. Die Seite ersetzt sich durch den Inhalt (`location.replace`). Das Artefakt füllt das Fenster und sieht aus wie in Claude erstellt, unabhängig vom Design des Portals. Nur wenn es lediglich eine Handy-Fassung gibt und der Bildschirm groß ist, bleibt sie in einem Rahmen in Handy-Breite.

Der Content-Host prüft bei jeder Auslieferung die Freigabe erneut. Ein Neuladen nach Ablauf des Tickets zeigt eine Seite mit dem Link zurück ins Portal. Die Vorschau in der Verwaltung öffnet genauso ein neues Fenster (`/admin/a/<id>/vorschau/<fassung>`); eine Handy-Fassung erscheint dort am Desktop im Rahmen.

**Übersichten** ([S-17](03-ENTSCHEIDUNGEN.md)):
- **Externe:** je Adresse, wie viele Artefakte sie derzeit sieht und wann sie zuletzt geöffnet hat. Aufgeklappt stehen je Artefakt Status, Ablauf, Aufrufe und wer eingeladen hat.
- **Interne:** je Person, was sie angelegt hat, wie viele aktive Freigaben sie vergeben und wie viele Einladungen sie gesendet hat. Aufgeklappt stehen die Artefakte, jeweils „angelegt“ oder „geteilt“.

**Design.** Die Oberfläche folgt dem SQUER-Design des SQUER Boards: Schrift Museo Sans, Logo, Farben aus `web/src/styles/tokens.css`, Navy-Kopfzeile, hell und dunkel nach Systemeinstellung ([S-18](03-ENTSCHEIDUNGEN.md)).

## 4. Daten

| Tabelle | Partition | Inhalt |
|---|---|---|
| `artifacts` | `artifact` | Titel und Beschreibung (DE, EN), Fassungen als JSON (Datei, Typ, Größe, hochgeladen von/am), angelegt/geändert von, archiviert am |
| `grants` | `grant` | Artefakt, E-Mail, Ablauf (leer = unbefristet), angelegt von, widerrufen am/von |
| `views` | Artefakt-ID | Freigabe, Fassung, E-Mail, Zeitpunkt |
| `invitations` | Artefakt-ID | Freigabe, E-Mail, gesendet am/von |
| `tickets` | `ticket` | Artefakt, Fassung, Zweck (`view`/`preview`), E-Mail, Ablauf |

Dateien liegen als `artifacts/<id>/<fassung>` im Blob Storage (z. B. `…/en-mobile`). Durch die Versionierung bleibt jeder frühere Upload abrufbar. Freigaben und Artefakte liegen in je einer Partition. Das reicht für einige Tausend Einträge; darüber braucht es einen Index je E-Mail-Adresse ([S-6](03-ENTSCHEIDUNGEN.md)).

## 5. Claude: Skill und Connector

Mitarbeitende erstellen Artefakte in Claude. Zwei Bausteine bringen sie unverändert ins Portal:

**Skill `squer-share-export`** ([S-22](03-ENTSCHEIDUNGEN.md), Quelle `skill/squer-share-export/`). Claude fragt zuerst, welche Sprachen und Ansichten die Person will (Vorschlag: alle vier), und erstellt dann eigenständige Dateien (DE/EN × Desktop/Handy) im Design des Artefakts, mit festen Dateinamen. Layout, Animationen und Interaktionen bleiben erhalten; was Empfänger tun, wird nirgends gespeichert oder gesendet, eingebettete fremde Seiten (`<iframe>`) sind gesperrt. Der Skill enthält die Regeln des Content-Hosts: vollständiges HTML-Dokument, das das ganze Fenster füllt; Skripte nur inline oder von den erlaubten CDNs mit exakter Version; keine Netzwerkzugriffe, kein Speicher, keine Funktionen von claude.ai; React-Artefakte als HTML mit React-UMD und Babel Standalone. `scripts/check_export.py` prüft die Dateien vor dem Hochladen. Getestet: Ein so exportiertes React-Artefakt läuft unter der CSP des Content-Hosts ganzseitig und interaktiv; `localStorage` ist gesperrt, wie im Skill beschrieben.

**Connector „SQUER Share“ (MCP)** ([S-21](03-ENTSCHEIDUNGEN.md)). Endpunkt `https://<function-host>/api/mcp`, Streamable HTTP ohne Sitzung. Mitarbeitende fügen ihn in Claude als eigenen Connector hinzu und melden sich mit ihrem SQUER-Konto an (OAuth über Entra ID, Scope `Share.Manage`). Jeder Aufruf trägt ein Zugriffstoken der Person; der Endpunkt prüft Signatur, Aussteller (SQUER-Mandant), Zielgruppe (App-Registrierung „SQUER Share MCP“), den Scope und die App-Rolle `Share.Admin`. Die Werkzeuge nutzen dieselben Services wie die Verwaltung und protokollieren mit der Adresse der Person:

| Werkzeug | Wirkung |
|---|---|
| `list_artifacts`, `get_artifact` | lesen: Artefakte, Fassungen, Freigaben, Aufrufe |
| `create_artifact`, `update_artifact` | anlegen; Texte ändern; `archived` nimmt offline („löschen“) oder stellt wieder her |
| `upload_version`, `remove_version` | Fassung hochladen oder ersetzen (höchstens 8 MB), Fassung herausnehmen |
| `change_grant_expiry`, `revoke_grant` | Ablauf einer Freigabe ändern (Tage, Datum, unbefristet); Freigabe widerrufen, endgültig ([S-23](03-ENTSCHEIDUNGEN.md)) |
| `preview_link` | Link auf eine Fassung, 10 Minuten gültig |

Neue Empfänger einladen gibt es nur in der Verwaltung, weil die Einladung aus dem eigenen Postfach geht ([S-16](03-ENTSCHEIDUNGEN.md)). Nichts wird gelöscht; Archivieren wirkt sofort für alle Empfänger. Solange `MCP_CLIENT_ID` leer ist, antwortet der Endpunkt mit 404.
