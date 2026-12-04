# Architektur

> **Status:** Gültig · Stand 05.12.2026 · Aufbau, Abläufe, Daten und Claude-Anbindung von SQUER Share.

## 1. Überblick

```
Externe ──(Mail + Einmalcode, Entra External ID)──┐
                                                  ▼
Mitarbeitende ──(SQUER-Mandant)────────────▶ Static Web App  (Portal + /admin, Anmeldung, Routenrechte)
                                                  │ linked backend (nur über die SWA erreichbar)
                                                  ▼
                                             Function App  ── Table Storage (Artefakte, Freigaben, Aufrufe, Einladungen, Tickets)
                                                  │        └─ Blob Storage (Dateien, versioniert)
Rahmen im Portal ◀── Content-Host ──────────────┤  /api/content/{ticket} unter dem eigenen Hostnamen der Function App
                                                  │
Claude (Connector) ──(Entra-Token, Share.Manage)─┘  /api/mcp, eigene Token-Prüfung
                                                     Timer purgeTrash (täglich): Papierkorb nach 30 Tagen endgültig löschen

Mitarbeitende ──(MSAL im Browser, Mail.Send delegiert)──▶ Microsoft Graph /me/sendMail  (Einladung aus dem eigenen Postfach)
```

Alles liegt in einer eigenen Ressourcengruppe; es gibt keine Verbindung zum SQUER Board ([S-1](03-ENTSCHEIDUNGEN.md)).

## 2. Code

| Ordner | Inhalt |
|---|---|
| `api/src/domain` | reine Regeln: Rollen aus Claims, Rechte je Artefakt (`access.ts`, `accessOf`), Status einer Person und „läuft bald ab“ (`people.ts`), Stufen der Mitglieder und Lesen älterer Einträge (`members.ts`), Frist des Papierkorbs (`trash.ts`), Gültigkeit von Freigaben, Wahl der Fassung (`variants.ts`), erlaubte Dateitypen, Header des Content-Hosts; `ports.ts` |
| `api/src/services` | `guest.ts` (Liste, Öffnen mit Wahl der Fassung, Ticket und Aufruf), `viewer.ts` (Öffnen für Interne im Betrachter), `admin.ts` (Artefakte, Fassungen, Freigaben, Ablauf, Widerruf, Einladungsprotokoll, Vorschau, Besitz), `members.ts` (intern teilen), `trash.ts` (Papierkorb, endgültiges Löschen), `overview.ts` (Seite „Benutzer“: Externe und Interne in einer Liste), `people.ts` (Sammel-Aktionen je Person), `content.ts` (Ticket → Datei); jede Funktion prüft das Recht über `accessOf` |
| `api/src/store` | `azureStore.ts` (Tables und Blob mit verwalteter Identität), `memoryStore.ts` (Tests, lokal) |
| `api/src/functions` | dünne HTTP-Routen unter `manage/…` (Azure Functions reserviert `admin`), die der Seite „Benutzer“ in `people.ts` (`manage/overview/users`, `manage/people/…`); Eingaben per zod (`api/src/contracts`); `mcp.ts` Endpunkt für Claude; `purge.ts` Timer für den Papierkorb |
| `api/src/mcp` | MCP-Server: `protocol.ts` (JSON-RPC, Streamable HTTP ohne Sitzung), `tools.ts` (Werkzeuge auf den Services der Verwaltung); Token-Prüfung in `api/src/platform/mcpToken.ts` und `api/src/domain/mcpAuth.ts` |
| `web/src` | React-Oberfläche; `pages/` Portal und Verwaltung, `pages/Viewer.tsx` der Betrachter für Externe und Interne (Artefakt im Rahmen, `pages/Frame.tsx`), `lib/login.ts` Ziel nach der Anmeldung, `lib/mail.ts` Versand über Graph, `i18n/` Texte DE/EN |
| `skill/squer-share-export` | Claude-Skill für den Export aus Claude in vier Fassungen, mit Prüfskript; `scripts/build-skill.sh` packt ihn als ZIP |
| `web/staticwebapp.config.template.json` | Anmeldung, Routenrechte, CSP; `scripts/render-swa-config.mjs` setzt die Werte beim Ausliefern |
| `web/demo/` | klickbare Demo: die echte Oberfläche mit den echten Services der API auf einem Speicher im Browser, ohne Netz; ersetzt nur Router, Mailversand und Portal-Adresse; der Content-Host wird im Browser nachgestellt. Nie Teil des Produktiv-Builds |
| `infra/` | Bicep, `deploy.sh`, statische Prüfungen |

## 3. Abläufe

**Rollen und Rechte** ([S-25](03-ENTSCHEIDUNGEN.md), [S-26](03-ENTSCHEIDUNGEN.md), Tabelle in [04 §1](04-SICHERHEIT.md)). Alle Mitarbeitenden (`employee`) kommen in die Verwaltung und sehen dort ihre eigenen Artefakte und die, die andere intern mit ihnen geteilt haben (Filter „Meine“, „Mit mir geteilt“). Admins (`share_admin`, App-Rolle `Share.Admin`) sehen zusätzlich „Alle“. Jedes Artefakt hat eine Besitzerin oder einen Besitzer und eine Liste interner Mitglieder mit je einer von drei Stufen: „Lesen“, „Lesen + Teilen“ oder „Bearbeiten“ (enthält das Teilen). Die Oberfläche zeigt nur die Knöpfe, die das Recht erlaubt; entscheidend ist die Prüfung in der API (`accessOf`). Externe dürfen nur lesen ([S-28](03-ENTSCHEIDUNGEN.md)).

**Intern teilen.** Im Abschnitt „Intern teilen“ einer Artefaktseite eine Adresse und eine der drei Stufen wählen: „Lesen“, „Lesen + Teilen“ oder „Bearbeiten“. Mitglieder ab „Lesen + Teilen“ fügen weitere hinzu, höchstens mit der eigenen Stufe; Stufen ändern und Mitglieder entfernen dürfen Besitzer*in und Admins. Optional geht danach eine Mail aus dem eigenen Postfach mit Link `https://<portal>/admin/a/<id>` (Text sichtbar und änderbar, wie bei der Einladung). Admins übertragen den Besitz; die bisherige Besitzerin bleibt Mitglied mit „Bearbeiten“.

**Löschen und Papierkorb** ([S-9](03-ENTSCHEIDUNGEN.md)). „Löschen“ verschiebt in den Papierkorb: Externe verlieren sofort den Zugriff, auch mit offenem Ticket. Die Seite „Papierkorb“ zeigt Besitzer*in, Mitgliedern mit „Bearbeiten“ und Admins die gelöschten Artefakte mit „wird endgültig gelöscht am …“ und „Wiederherstellen“. Die Timer-Function `purgeTrash` löscht täglich um 02:30 UTC alles, was 30 Tage im Papierkorb liegt, mit Freigaben, Einladungen, Aufrufen, Tickets und allen Blob-Versionen. Daneben bleibt „Archivieren“: offline für Externe ohne Frist, ohne Löschen.

**Hochladen.** Eine interne Person legt ein Artefakt an und ist dann seine Besitzerin oder sein Besitzer, mit Titel und Beschreibung auf Deutsch und optional auf Englisch. Je Artefakt gibt es bis zu vier **Fassungen**: Deutsch oder Englisch, jeweils für Desktop oder Handy ([S-15](03-ENTSCHEIDUNGEN.md)). Jede Fassung ist eine eigene Datei, die sich einzeln ersetzen oder entfernen lässt. Den Dateityp bestimmt der Dateiname, nicht der Browser. Erstellt werden die Fassungen in Claude mit dem Skill `squer-share-export` (§5); dessen Dateien (`<kurzname>.de-desktop.html` usw.) lädt „Export aus Claude hochladen“ auf einmal hoch, die Fassung ergibt sich aus dem Namen. Alternativ lädt Claude sie über den Connector direkt hoch (§5).

**Einladen.** Einladen darf, wer das Recht „teilen“ hat. Eingeladen wird in einem Schritt ([S-16](03-ENTSCHEIDUNGEN.md)): E-Mail-Adresse und Zugriffsdauer eingeben (7, 30 oder 90 Tage, bis zu einem Datum oder unbefristet), dann zeigt die Verwaltung Betreff und Text auf Deutsch oder Englisch. Die Person ändert sie bei Bedarf und klickt auf „Freigeben und aus meinem Postfach senden“. Dann geschieht der Reihe nach:
1. Die API legt die Freigabe für die Adresse an.
2. Der Browser holt per MSAL ein Token mit `Mail.Send` (delegiert) für genau das angemeldete Konto und sendet über `POST /me/sendMail`. Die Mail liegt danach in den Gesendeten Elementen dieser Person.
3. Die API protokolliert die Einladung.

Auf der Seite „Benutzer“ lädt „Person einladen“ (das runde „+“) eine externe Adresse zu mehreren Artefakten auf einmal ein (nur Artefakte mit Recht „teilen“ und mit Datei): eine Mail mit allen Links, je Artefakt eine Freigabe und ein Eintrag im Einladungsprotokoll ([S-27](03-ENTSCHEIDUNGEN.md)); „Weitere Artefakte freigeben …“ im Menü einer Person tut dasselbe für eine bekannte Adresse. Im selben Dialog fügt der Reiter „Intern“ eine Kollegin oder einen Kollegen mit einer Stufe zu mehreren Artefakten hinzu, optional mit einer Benachrichtigung aus dem eigenen Postfach ([S-52](03-ENTSCHEIDUNGEN.md)).

Scheitert der Versand, bleibt die Freigabe bestehen und ist als „freigegeben, Mail nicht gesendet“ markiert; „Erneut einladen“ wiederholt den Versand. Externe müssen **nirgends von Hand angelegt werden**: Beim Freigeben legt die API ihr Konto im External-ID-Mandanten an, falls es noch nicht existiert; selbst registrieren können sie sich nicht ([S-2](03-ENTSCHEIDUNGEN.md)). Scheitert das Anlegen, wird nichts freigegeben. Je Adresse und Artefakt gibt es höchstens eine aktive Freigabe; eine erneute Einladung derselben Adresse ändert nur den Ablauf. Der Ablauf lässt sich ändern, auch auf unbefristet. Ein Widerruf ist endgültig und wirkt sofort.

**Ansehen: ein Link, ein Betrachter** ([S-30](03-ENTSCHEIDUNGEN.md)). Jedes Artefakt hat einen dauerhaften Link `https://<portal>/a/<id>`. Er steht in der Einladung, und „Link kopieren“ in der Verwaltung kopiert ihn. Er gilt für Externe und Interne, verlangt immer die Anmeldung und zeigt das Artefakt immer **im Rahmen des Portals**; der Browser wechselt nie auf den Content-Host, die Adresszeile bleibt beim Portal.
1. Wer unangemeldet kommt, sieht die Anmeldeseite. Beide Anmeldungen (E-Mail mit Einmalcode, SQUER-Konto) führen danach zurück auf genau diesen Link (`post_login_redirect_uri`). Als Ziel gelten nur Pfade, die der Router der Oberfläche kennt (`web/src/lib/login.ts`), also nie eine fremde Adresse.
2. Nach der Anmeldung entscheidet das Recht, und die Oberfläche wählt den Endpunkt nach der Rolle: Externe öffnen über `POST /api/me/artifacts/{id}/open` (aktive Freigabe ihrer Adresse; der Aufruf wird mit Fassung protokolliert), Interne über `POST /api/manage/artifacts/{id}/open` (Recht „ansehen“ aus `accessOf`, `api/src/services/viewer.ts`; kein Aufruf im Protokoll, Ticket mit Zweck `preview`). Beide schicken Sprache und Ansicht; die API wählt die Fassung: zuerst die genaue, dann dieselbe Sprache in der anderen Ansicht, dann die andere Sprache.
3. Der Betrachter (`web/src/pages/Viewer.tsx`) zeigt eine schmale Leiste und darunter das Artefakt nahezu bildschirmfüllend in einem Rahmen mit Sandbox (`Frame.tsx`). Die Leiste enthält „Zurück zur Übersicht“, den Titel, die Sprachwahl (wenn es Deutsch und Englisch gibt) und „Vollbild“ (Fullscreen-API auf dem Rahmen, keine neue Adresse). Interne sehen zusätzlich den Umschalter Desktop/Handy und, mit Recht „bearbeiten“ oder „teilen“, „Verwalten“ (`/admin/a/<id>`). Bei Externen ergibt sich die Ansicht aus der Breite des Fensters (Handy bis 640 px). Eine Handy-Fassung erscheint auf großem Bildschirm in Handy-Breite. Auf schmalen Bildschirmen ist die Leiste einzeilig, das Artefakt füllt den Rest.
4. Ein Ticket holt die Seite erst in dem Moment, in dem der Rahmen es lädt, und jedes nur einmal: beim Öffnen, nach jedem Neuladen und bei jedem Wechsel von Sprache oder Ansicht ein neues. Die Ticket-Adresse steht nur im `src` des Rahmens, nie in einem Link, in der Adresszeile oder im Verlauf.
5. Ohne Recht zeigt der Betrachter die Seite „Kein Zugriff“ mit dem Hinweis, sich an die Person zu wenden, die den Link geschickt hat. Die API antwortet für unbekannte, nicht freigegebene, abgelaufene, widerrufene, archivierte und gelöschte Artefakte gleich („nicht gefunden“); die Seite nennt deshalb keinen Grund und nicht, ob es das Artefakt gibt.

Die Liste der Externen zeigt nur aktive Freigaben ihrer Adresse, mit Titel und Beschreibung in der Sprache ihrer Oberfläche; „Öffnen“ (bei zwei Sprachen „Auf Deutsch öffnen“ und „Open in English“) führt im selben Tab in den Betrachter. „Vorschau“ in der Verwaltung führt in denselben Betrachter, mit der gewählten Fassung als Start (`/admin/a/<id>/vorschau/<fassung>`, nur für Interne). Der frühere Link `/a/<id>/oeffnen/<de|en>` gilt weiter und startet den Betrachter in dieser Sprache. Der Content-Host prüft bei jeder Auslieferung die Freigabe erneut. Ein Ticket ist ein Einmal-Ticket ([S-31](03-ENTSCHEIDUNGEN.md), [04-SICHERHEIT.md](04-SICHERHEIT.md) §2): innerhalb von 60 Sekunden einzulösen, danach 20 Sekunden Nachfrist; ein verbrauchtes Ticket oder ein Aufruf der Ticket-Adresse direkt in der Adresszeile zeigt nur den Hinweis, das Artefakt über das Portal zu öffnen.

**Benutzer** ([S-17](03-ENTSCHEIDUNGEN.md), [S-50](03-ENTSCHEIDUNGEN.md), [S-51](03-ENTSCHEIDUNGEN.md)). Eine Seite `/admin/benutzer` zeigt alle Personen mit Zugriff, Externe und Interne in einer Liste; `/admin/benutzer/extern` und `/admin/benutzer/intern` filtern, die früheren Adressen `/admin/externe` und `/admin/interne` führen dorthin (`web/src/lib/routes.ts`, `movedPath`). Die Daten kommen aus `GET /api/manage/overview/users` (`api/src/services/overview.ts`): für Mitarbeitende nur Personen an Artefakten, die sie sehen dürfen, und je Person nur diese Artefakte; Admins sehen alles ([S-13](03-ENTSCHEIDUNGEN.md)).
- **Liste:** je Person Adresse (bei Externen mit Domain), Typ, Anzahl Artefakte, „Geteilt von“, „Zuletzt geöffnet“ (Externe) und Status: „aktiv“, „läuft ab am …“ (eine aktive Freigabe endet in den nächsten 7 Tagen), „abgelaufen“ oder „widerrufen“. Umschalter „Alle / Extern / Intern“, Suche und Statusfilter wirken im Browser auf die geladene Liste (`web/src/lib/users.ts`). Am Handy stehen Karten statt der Tabelle.
- **Details** (aufgeklappt): bei Externen je Artefakt Ablauf, wer freigegeben hat, wie oft geöffnet, mit „Ablauf ändern“ und „Widerrufen“; bei Internen je Artefakt die Stufe (oder „Besitzer*in“), mit Stufe ändern und „Entfernen“. Die Knöpfe erscheinen nur, wo die angemeldete Person das am Artefakt darf; sonst steht dort „nur <Besitzer*in> / Admin“.
- **Menü „⋯“:** „Weitere Artefakte freigeben …“, „Erneut einladen“, „Ablauf ändern für alle“, „Verlängern um 30/90 Tage“ (wenn bald ablaufend), „Alle Freigaben widerrufen“ mit Anzahl in der Rückfrage; bei Internen „Aus allen Artefakten entfernen“. Die Sammel-Aktionen laufen über `POST /api/manage/people/…` (`api/src/services/people.ts`) und ändern nur, was die Person am einzelnen Artefakt darf; die Antwort nennt, wie viele geändert wurden und wie viele unverändert blieben.

**Design.** Die Oberfläche folgt dem SQUER-Design des SQUER Boards: Schrift Museo Sans, Logo, Farben aus `web/src/styles/tokens.css`, Navy-Kopfzeile, hell und dunkel nach Systemeinstellung ([S-18](03-ENTSCHEIDUNGEN.md)).

## 4. Daten

| Tabelle | Partition | Inhalt |
|---|---|---|
| `artifacts` | `artifact` | Titel und Beschreibung (DE, EN), Fassungen als JSON (Datei, Typ, Größe, hochgeladen von/am), angelegt/geändert von, archiviert am, Besitzer*in (`ownerEmail`; fehlt es, gilt `createdBy`), Mitglieder als JSON (`membersJson`: Adresse, Stufe `level` = `read`, `share` oder `edit`, hinzugefügt von/am; ältere Einträge mit `access` und `canShare` werden beim Lesen umgerechnet, `api/src/domain/members.ts`), gelöscht am/von (Papierkorb) |
| `grants` | `grant` | Artefakt, E-Mail, Ablauf (leer = unbefristet), angelegt von, widerrufen am/von |
| `views` | Artefakt-ID | Freigabe, Fassung, E-Mail, Zeitpunkt |
| `invitations` | Artefakt-ID | Freigabe, E-Mail, gesendet am/von |
| `tickets` | `ticket` | Artefakt, Fassung, Zweck (`view`/`preview`), E-Mail, Ablauf (Frist für den ersten Abruf), erster Abruf (`firstUsedAt`, leer = unbenutzt) |

Dateien liegen als `artifacts/<id>/<fassung>` im Blob Storage (z. B. `…/en-mobile`). Durch die Versionierung bleibt jeder frühere Upload abrufbar, bis das Artefakt nach dem Papierkorb endgültig gelöscht wird; dann löscht `purgeTrash` alle Versionen. Freigaben und Artefakte liegen in je einer Partition. Das reicht für einige Tausend Einträge; darüber braucht es einen Index je E-Mail-Adresse ([S-6](03-ENTSCHEIDUNGEN.md)).

## 5. Claude: Skill und Connector

Mitarbeitende erstellen Artefakte in Claude. Zwei Bausteine bringen sie unverändert ins Portal:

**Skill `squer-share-export`** ([S-22](03-ENTSCHEIDUNGEN.md), Quelle `skill/squer-share-export/`). Claude fragt zuerst, welche Sprachen und Ansichten die Person will (Vorschlag: alle vier), und erstellt dann eigenständige Dateien (DE/EN × Desktop/Handy) im Design des Artefakts, mit festen Dateinamen. Layout, Animationen und Interaktionen bleiben erhalten; was Empfänger tun, wird nirgends gespeichert oder gesendet, eingebettete fremde Seiten (`<iframe>`) sind gesperrt. Der Skill enthält die Regeln des Content-Hosts: vollständiges HTML-Dokument, das das ganze Fenster füllt; Skripte nur inline oder von den erlaubten CDNs mit exakter Version; keine Netzwerkzugriffe, kein Speicher, keine Funktionen von claude.ai; React-Artefakte als HTML mit React-UMD und Babel Standalone. `scripts/check_export.py` prüft die Dateien vor dem Hochladen. Getestet: Ein so exportiertes React-Artefakt läuft unter der CSP des Content-Hosts ganzseitig und interaktiv; `localStorage` ist gesperrt, wie im Skill beschrieben.

**Connector „SQUER Share“ (MCP)** ([S-21](03-ENTSCHEIDUNGEN.md)). Endpunkt `https://<function-host>/api/mcp`, Streamable HTTP ohne Sitzung. Mitarbeitende fügen ihn in Claude als eigenen Connector hinzu und melden sich mit ihrem SQUER-Konto an (OAuth über Entra ID, Scope `Share.Manage`). Jeder Aufruf trägt ein Zugriffstoken der Person; der Endpunkt prüft Signatur, Aussteller (SQUER-Mandant), Zielgruppe (App-Registrierung „SQUER Share MCP“) und den Scope. Jede Person ist `employee`, mit App-Rolle `Share.Admin` auch `share_admin`. Die Werkzeuge nutzen dieselben Services wie die Verwaltung, also dieselben Rechte (`accessOf`), und protokollieren mit der Adresse der Person:

| Werkzeug | Wirkung |
|---|---|
| `list_artifacts`, `get_artifact` | lesen: sichtbare Artefakte (Filter `all`, `mine`, `shared`), Besitzer*in, Rechte, Fassungen, Freigaben, Aufrufe |
| `create_artifact`, `update_artifact` | anlegen (die Person wird Besitzer*in); Texte ändern; `archived` nimmt offline ohne Löschen oder wieder online |
| `delete_artifact`, `restore_artifact`, `list_trash` | in den Papierkorb verschieben („löschen“), wiederherstellen, Papierkorb mit Datum der endgültigen Löschung |
| `upload_version`, `remove_version` | Fassung hochladen oder ersetzen (höchstens 8 MB), Fassung herausnehmen |
| `change_grant_expiry`, `revoke_grant` | Ablauf einer Freigabe ändern (Tage, Datum, unbefristet); Freigabe widerrufen, endgültig ([S-23](03-ENTSCHEIDUNGEN.md)) |
| `preview_link` | Link auf die Vorschau einer Fassung im Portal (`/admin/a/<id>/vorschau/<fassung>`, mit Anmeldung); kein Ticket, weil sich eine Ticket-URL nicht als Link öffnen lässt ([S-31](03-ENTSCHEIDUNGEN.md)) |

Neue Empfänger einladen gibt es nur in der Verwaltung, weil die Einladung aus dem eigenen Postfach geht ([S-16](03-ENTSCHEIDUNGEN.md)). Löschen und Archivieren wirken sofort für alle Empfänger; endgültig gelöscht wird erst 30 Tage nach dem Löschen. Solange `MCP_CLIENT_ID` leer ist, antwortet der Endpunkt mit 404.
