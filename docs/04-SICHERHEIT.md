# Sicherheit

> **Status:** Gültig · Stand 05.12.2026 · Rechte, Trennung der Origins, Datenschutz.

## 1. Rechte

| Wer | Anmeldung | Rolle | Darf |
|---|---|---|---|
| Admins: Mitarbeitende mit App-Rolle `Share.Admin` | SQUER-Mandant (`aad`) | `share_admin` (dazu `employee`) | alles in `/admin` über alle Artefakte: anlegen, bearbeiten, löschen, wiederherstellen, intern und extern teilen, Mitglieder ändern, Besitz übertragen; Übersichten „Externe“, „Interne“ und Papierkorb über alles |
| Mitarbeitende: jedes Konto des SQUER-Mandanten | SQUER-Mandant (`aad`) | `employee` | `/admin` mit eigenen und mit ihnen geteilten Artefakten und mit den Workspaces, in denen sie Mitglied sind, je nach Rechten (Tabellen unten); neue Artefakte anlegen (sie werden Besitzer*in), Workspaces anlegen |
| Externe | External ID (`externalid`), E-Mail + Einmalcode | `guest` | **nur Lesen, immer** ([S-28](03-ENTSCHEIDUNGEN.md)): Liste und Öffnen der Artefakte, die ihrer Adresse aktiv freigegeben sind; nie bearbeiten, löschen, teilen oder Mitglied sein |
| Mitarbeitende in Claude | Connector, Entra-Token mit Scope `Share.Manage` | `employee`, mit App-Rolle auch `share_admin` | Werkzeuge aus [01 §5](01-ARCHITEKTUR.md) mit denselben Rechten wie in `/admin`; nicht einladen |
| alle anderen | – | – | Landeseite |

Rechte je Artefakt (`accessOf` in `api/src/domain/access.ts`; jede Funktion der Verwaltung und jedes Werkzeug des Connectors prüft darüber):

| Recht | Admin | Besitzer*in | Mitglied „Bearbeiten“ (`edit`) | Mitglied „Lesen + Teilen“ (`share`) | Mitglied „Lesen“ (`read`) | andere Mitarbeitende | Externe |
|---|---|---|---|---|---|---|---|
| ansehen (Details, Fassungen, Freigaben, Aufrufe, Vorschau) | ja | ja | ja | ja | ja | nein („nicht gefunden“) | nein |
| teilen: Mitglieder hinzufügen, extern einladen, Ablauf ändern, widerrufen | ja | ja | ja; intern bis „Bearbeiten“ | ja; intern bis „Lesen + Teilen“ | nein | nein | nein |
| bearbeiten (Texte, Fassungen, Deaktivieren, Verschieben) | ja | ja | ja | nein | nein | nein | nein |
| löschen (Papierkorb) und wiederherstellen | ja | ja | ja | nein | nein | nein | nein |
| Stufen anderer ändern, Mitglieder entfernen | ja | ja | nein | nein | nein | nein | nein |
| Besitz übertragen | ja | nein | nein | nein | nein | nein | nein |

Die drei Stufen bauen aufeinander auf ([S-26](03-ENTSCHEIDUNGEN.md)): jede enthält die darunter, „Bearbeiten“ also immer auch das Teilen. Mitglieder vergeben höchstens die eigene Stufe und nur an Adressen, die noch kein Mitglied sind (`mayAddMember`).

**Workspaces** ([S-40](03-ENTSCHEIDUNGEN.md), [S-41](03-ENTSCHEIDUNGEN.md)). Liegt ein Artefakt in einem Workspace, gibt die Stufe im Workspace dieselben Rechte wie eine Mitgliedschaft am Artefakt; „Bearbeiten“ im Workspace gibt dort alle Rechte, weil es im Workspace keine Besitzerin und keinen Besitzer gibt. Einzelne Mitgliedschaften am Artefakt gelten zusätzlich, die höhere Stufe gewinnt.

| Recht im Workspace | Admin | Mitglied „Bearbeiten“ | Mitglied „Lesen + Teilen“ | Mitglied „Lesen“ | andere Mitarbeitende | Externe |
|---|---|---|---|---|---|---|
| Workspace, Ordner und Artefakte darin sehen | ja | ja | ja | ja | nein („nicht gefunden“) | **nie** |
| Artefakte darin intern und extern teilen | ja | ja | ja | nein | nein | nie |
| Artefakte anlegen, bearbeiten, deaktivieren, löschen, wiederherstellen; Stufen einzelner Mitglieder ändern | ja | ja | nein | nein | nein | nie |
| Artefakte hinein-, heraus- und im Workspace verschieben (zusätzlich „Bearbeiten“ am Artefakt und im anderen Workspace) | ja | ja | nein | nein | nein | nie |
| Ordner anlegen, umbenennen, verschieben, leer löschen | ja | ja | nein | nein | nein | nie |
| Mitglieder des Workspace verwalten, umbenennen, leeren Workspace löschen | ja | ja | nein | nein | nein | nie |
| Besitz eines Artefakts übertragen | nein (im Workspace nicht möglich) | nein | nein | nein | nein | nie |

Mindestens ein Mitglied mit „Bearbeiten“ bleibt in jedem Workspace. Externe (`guest`) bekommen über einen Workspace nie ein Recht, auch wenn ihre Adresse dort als Mitglied stünde: `workspaceLevel` und `accessOf` geben nur Personen etwas, die sich über den SQUER-Mandanten angemeldet haben; ein Eintrag wirkt also nur für ein SQUER-Konto mit genau dieser Adresse. Externe Freigaben eines Artefakts bleiben beim Verschieben unverändert; sie hängen am Artefakt, nicht am Ort. `accessOf` berücksichtigt einen Workspace nur, wenn der aufrufende Service ihn geladen und mitgegeben hat; ohne ihn zählen nur Admin-Rolle und einzelne Mitgliedschaft. Die Übersichten „Externe“ und „Interne“ (`overview.ts`) geben ihn noch nicht mit und zeigen Mitarbeitenden deshalb Artefakte aus Workspaces nur, wenn sie dort auch einzeln Mitglied sind (zu wenig, nie zu viel).

Ein Artefakt im Papierkorb sehen nur, wer es löschen darf, und dort ist nur „Wiederherstellen“ möglich.

- Die Rollen vergibt `/api/roles` nur aus den Claims der Anmeldung (`api/src/domain/roles.ts`). `employee` setzt den SQUER-Mandanten voraus, `share_admin` zusätzlich die App-Rolle; eine Anmeldung über External ID wird nie `employee` oder `share_admin`.
- Die API prüft Anmeldeweg und Rolle zusammen (`api/src/platform/principal.ts`). Eine Rolle aus dem falschen Anmeldeweg zählt nicht. `accessOf` gibt nur Anmeldungen über den SQUER-Mandanten mit internen Rollen ein Recht; eine als Mitglied eingetragene externe Adresse wirkt deshalb nie.
- Die Routen der Static Web App sperren `/admin`, `/api/manage/*` und `/mail-redirect.html` (nur `share_admin`, `employee`) und `/api/me/*` (nur `guest`) zusätzlich, unabhängig von der Oberfläche.
- Der Link `/a/<id>` ist für Externe und Interne derselbe ([S-30](03-ENTSCHEIDUNGEN.md)); die Seite selbst ist eine leere Hülle ohne Daten. Die Rollenbindung bleibt getrennt: Externe öffnen nur über `/api/me/artifacts/{id}/open` (Freigabe), Interne nur über `/api/manage/artifacts/{id}/open` (`accessOf(...).view`). Keiner der beiden Endpunkte nimmt die andere Rolle an, weder in den Routen der Static Web App noch in der API (`api/tests/viewer.test.ts`).
- Nach der Anmeldung geht es zurück auf den geöffneten Link. Als Ziel setzt die Oberfläche nur Pfade, die ihr Router kennt (`web/src/lib/login.ts`, Test in `web/tests/lib.test.ts`); fremde Hosts, `//host`, Abfragen und unbekannte Pfade fallen auf die Startseite zurück (kein Open Redirect).
- Die Function App beantwortet jeden Aufruf, der nicht über die Static Web App kommt, mit 401 (`functionAuth` in `infra/main.bicep`). Ausnahmen sind `/api/content` und `/api/content/*`, die keinen Anmeldekopf lesen, sowie `/api/mcp` und `/api/mcp/*`, das nur ein selbst geprüftes Entra-Token gelten lässt und den Kopf `x-ms-client-principal` nie liest. `infra/tests/infra.test.mjs` prüft, dass keine andere Route unter diesen Pfaden liegt. Die CD prüft das nach jeder Auslieferung.
- Externe können sich nicht selbst registrieren (Benutzerflow ohne Registrierung, [S-2](03-ENTSCHEIDUNGEN.md)). Konten legt nur die API beim Freigeben an. Dafür meldet sich die Identität `id-share` ohne Secret über eine föderierte Anmeldung an der App „SQUER Share Gastkonten“ an; deren Recht `User.ReadWrite.All` gilt nur im External-ID-Mandanten, der außer den Externen nur dessen Administratoren enthält. Im SQUER-Mandanten hat die App kein Recht.
- Unbekannte, deaktivierte, gelöschte und nicht freigegebene Artefakte antworten Externen gleich („nicht gefunden“); ebenso antworten die Verwaltung und der Betrachter Mitarbeitenden ohne Recht „ansehen“. So lassen sich IDs nicht ausprobieren. Die Seite „Kein Zugriff“ des Betrachters nennt deshalb keinen Grund.

## 2. Trennung der Origins

Artefakte sind fremdes HTML mit Skripten. Sie dürfen weder die Sitzung des Portals noch dessen API erreichen.

1. **Anderer Host:** Ausgeliefert wird nur unter dem Hostnamen der Function App, nie unter dem Portal. Die Static Web App sperrt `/api/content/*`.
2. **CSP-Sandbox:** HTML und SVG bekommen `sandbox` ohne `allow-same-origin`, auch beim direkten Öffnen im eigenen Tab. Sie haben einen undurchsichtigen Origin, keinen Zugriff auf Cookies oder Speicher, `connect-src 'none'` und `form-action 'none'`. Skripte, Styles und Schriften laden nur von den CDNs, die Claude-Artefakte nutzen.
3. **Immer im Rahmen des Portals:** Die Oberfläche navigiert nie auf den Content-Host ([S-30](03-ENTSCHEIDUNGEN.md)). Das Artefakt läuft in einem `iframe` mit dem Attribut `sandbox` ohne `allow-same-origin` (HTML und SVG); die CSP des Content-Hosts setzt dieselbe Sandbox noch einmal. Einbetten darf nur das Portal (`frame-ancestors`); das Portal erlaubt als Rahmenquelle nur den Content-Host (`frame-src`). „Vollbild“ vergrößert nur diesen Rahmen.
4. **Einmal-Ticket statt Link** ([S-31](03-ENTSCHEIDUNGEN.md)): Die URL des Inhalts ist ein Ticket, das genau einmal eingelöst wird.
   - Es muss innerhalb von **60 Sekunden** nach der Ausstellung zum ersten Mal abgerufen werden (`TICKET_REDEEM_WINDOW_MS`). Der erste Abruf markiert es als benutzt (`firstUsedAt`).
   - Danach gilt eine **Nachfrist von 20 Sekunden** ab dem ersten Abruf (`TICKET_GRACE_MS`), weil Browser PDFs mit mehreren Range-Requests laden und manche doppelt anfragen. Danach antwortet der Content-Host wie bei einem unbekannten Ticket (404 mit dem Weg zurück ins Portal). Eine kopierte URL ist damit spätestens 20 Sekunden nach dem Öffnen wertlos; innerhalb der Nachfrist bleibt sie abrufbar.
   - Das Markieren ist gegen parallele Abrufe robust: Table Storage schreibt `firstUsedAt` nur mit dem gelesenen ETag; wer verliert, liest den Wert des Gewinners. Die Nachfrist zählt immer ab dem ersten gespeicherten Abruf und lässt sich nicht verlängern.
   - **Kein Direktaufruf:** Ein Aufruf in der Adresszeile oder als Link (`Sec-Fetch-Dest: document`) bekommt keinen Inhalt, sondern 403 mit dem Hinweis, das Artefakt über das Portal zu öffnen; das Ticket wird dabei nicht verbraucht. Ausgeliefert wird nur in den Rahmen des Portals (`iframe`, `embed`, `object`). Den Header setzt der Browser, Skripte können ihn nicht ändern. Fehlt er (ältere Browser, Werkzeuge wie `curl`), wird das Ticket normal geprüft: Die Sperre ist eine Hürde gegen das Weitergeben im Browser, der Schutz ist das Einmal-Ticket.
   - Die Freigabe wird bei jedem Abruf erneut geprüft, auch in der Nachfrist. Ein Abruf, der nichts ausliefert, verbraucht das Ticket nicht.
   - Alle Antworten des Content-Hosts tragen `Cache-Control: no-store`. `Referrer-Policy: no-referrer` verhindert, dass die URL an CDNs gelangt. Ein weitergeleiteter Portal-Link verlangt die Anmeldung mit der freigegebenen Adresse.
   - Die Oberfläche holt ein Ticket erst, wenn der Rahmen es sofort lädt, verwendet keines zweimal und schreibt die Ticket-Adresse nur in das `src` des Rahmens, nie in einen Link, die Adresszeile oder den Verlauf.

PDFs und Bilder laufen ohne Sandbox, weil Browser PDFs darin nicht anzeigen. Sie führen kein Skript im Kontext des Portals aus.

## 3. Mail

Die API hat kein Mailrecht. Eingeladen wird aus dem Browser der angemeldeten Person mit deren delegiertem `Mail.Send`; das Token liegt nur im Session-Speicher dieses Tabs. Vor dem Senden prüft die Oberfläche, dass das Microsoft-Konto dieselbe Adresse hat wie die Anmeldung.

## 3a. Connector (MCP)

- Nur delegierte Tokens einer Person: App-only-Tokens haben keinen Scope und werden abgewiesen. Geprüft werden Signatur (Schlüssel des SQUER-Mandanten), Aussteller, Zielgruppe, Lebensdauer, Mandant und Scope `Share.Manage`; die App-Rolle `Share.Admin` macht die Person zum Admin, sonst ist sie `employee` (`api/src/domain/mcpAuth.ts`, Tests in `api/tests/mcp.test.ts` und `api/tests/rights.test.ts`). Externe haben kein Token des SQUER-Mandanten.
- Ruft ein Browser auf, muss sein Origin in `MCP_ALLOWED_ORIGINS` stehen (Schutz vor DNS-Rebinding und fremden Seiten).
- Die Werkzeuge prüfen über `accessOf` dieselben Rechte wie die Verwaltung und haben keine zum Einladen; neue Freigaben entstehen nur mit der Einladung in der Verwaltung. Jede Änderung trägt die Adresse der Person; jeder Werkzeugaufruf steht im Log der Function App.
- Inhalte, die Claude hochlädt, laufen wie jedes Artefakt in der Sandbox des Content-Hosts.

## 4. Datenschutz

Gespeichert werden E-Mail-Adressen der Empfänger, Zeitpunkte ihrer Aufrufe, wer wann eingeladen hat und die Adressen interner Mitglieder. Gelöschte Artefakte liegen 30 Tage im Papierkorb; danach löscht die Timer-Function `purgeTrash` (täglich 02:30 UTC) Datensatz, Freigaben, Einladungen, Aufrufe, Tickets und alle Dateiversionen ([S-9](03-ENTSCHEIDUNGEN.md)). Gelöschte Blobs hält die Soft-Delete-Einstellung des Speicherkontos noch bis zu 30 Tage (`deleteRetentionPolicy` in `infra/main.bicep`). Für Aufrufe noch bestehender Artefakte gibt es keine automatische Löschung ([S-29](03-ENTSCHEIDUNGEN.md)). External ID speichert die Konten der Externen im eigenen Mandanten, getrennt vom SQUER-Mandanten.

## 5. Bekannte Grenzen

- Wer ein Artefakt sehen darf, kann es speichern, abfotografieren oder weitergeben. Freigaben steuern den Zugang, nicht die Verbreitung.
- Größe des Uploads: Ob die Static Web App 25 MB an die API durchreicht, ist bei der Abnahme zu prüfen ([02 §6](02-BETRIEB.md)).
