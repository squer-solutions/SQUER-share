# Sicherheit

> **Status:** Gültig · Stand 05.12.2026 · Rechte, Trennung der Origins, Datenschutz.

## 1. Rechte

| Wer | Anmeldung | Rolle | Darf |
|---|---|---|---|
| Admins: Mitarbeitende mit App-Rolle `Share.Admin` | SQUER-Mandant (`aad`) | `share_admin` (dazu `employee`) | alles in `/admin` über alle Artefakte: anlegen, bearbeiten, löschen, wiederherstellen, intern und extern teilen, Mitglieder ändern, Besitz übertragen; Seite „Benutzer“ und Papierkorb über alles |
| Mitarbeitende: jedes Konto des SQUER-Mandanten | SQUER-Mandant (`aad`) | `employee` | `/admin` mit eigenen und mit ihnen geteilten Artefakten und mit den Workspaces, in denen sie Mitglied sind, je nach Rechten (Tabellen unten); neue Artefakte anlegen (sie werden Besitzer*in), Workspaces anlegen; Seite „Benutzer“ nur mit Personen an diesen Artefakten |
| Externe | External ID (`externalid`), E-Mail + Einmalcode | `guest` | **nur Lesen, immer** ([S-28](03-ENTSCHEIDUNGEN.md)): Liste und Öffnen der Artefakte, die ihrer Adresse aktiv freigegeben sind; nie bearbeiten, löschen, teilen oder Mitglied sein |
| Mitarbeitende in Claude | Connector, Entra-Token mit Scope `Share.Manage` | `employee`, mit App-Rolle auch `share_admin` | Werkzeuge aus [01 §5](01-ARCHITEKTUR.md) mit denselben Rechten wie in `/admin`; nicht einladen |
| alle anderen | – | – | Landeseite |

Rechte je Artefakt (`accessOf` in `api/src/domain/access.ts`; jede Funktion der Verwaltung und jedes Werkzeug des Connectors prüft darüber):

| Recht | Admin | Besitzer*in | Mitglied „Bearbeiten“ (`edit`) | Mitglied „Lesen + Teilen“ (`share`) | Mitglied „Lesen“ (`read`) | andere Mitarbeitende | Externe |
|---|---|---|---|---|---|---|---|
| ansehen (Details, Fassungen, Freigaben, Aufrufe, Vorschau) | ja | ja | ja | ja | ja | nein („nicht gefunden“) | nein |
| teilen: Mitglieder hinzufügen, extern einladen, Ablauf ändern, widerrufen | ja | ja | ja; intern bis „Bearbeiten“ | ja; intern bis „Lesen + Teilen“ | nein | nein | nein |
| bearbeiten (Texte, Fassungen, Deaktivieren, Verschieben) | ja | ja | ja | nein | nein | nein | nein |
| frühere Dateien einer Fassung sehen, ansehen und wiederherstellen ([S-74](03-ENTSCHEIDUNGEN.md), §2b) | ja | ja | ja | nein | nein | nein | nein |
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
| Standard-Ablauf für externe Freigaben festlegen ([S-76](03-ENTSCHEIDUNGEN.md)) | ja | ja | nein | nein | nein | nie |
| Besitz eines Artefakts übertragen | nein (im Workspace nicht möglich) | nein | nein | nein | nein | nie |

Mindestens ein Mitglied mit „Bearbeiten“ bleibt in jedem Workspace. Externe (`guest`) bekommen über einen Workspace nie ein Recht, auch wenn ihre Adresse dort als Mitglied stünde: `workspaceLevel` und `accessOf` geben nur Personen etwas, die sich über den SQUER-Mandanten angemeldet haben; ein Eintrag wirkt also nur für ein SQUER-Konto mit genau dieser Adresse. Externe Freigaben eines Artefakts bleiben beim Verschieben unverändert; sie hängen am Artefakt, nicht am Ort. `accessOf` berücksichtigt einen Workspace nur, wenn der aufrufende Service ihn geladen und mitgegeben hat; ohne ihn zählen nur Admin-Rolle und einzelne Mitgliedschaft. Die Übersichten „Externe“ und „Interne“ (`overview.ts`) geben ihn noch nicht mit und zeigen Mitarbeitenden deshalb Artefakte aus Workspaces nur, wenn sie dort auch einzeln Mitglied sind (zu wenig, nie zu viel).

Ein Artefakt im Papierkorb sehen nur, wer es löschen darf, und dort ist nur „Wiederherstellen“ möglich.

- Die Rollen vergibt `/api/roles` nur aus den Claims der Anmeldung (`api/src/domain/roles.ts`). `employee` setzt den SQUER-Mandanten voraus, `share_admin` zusätzlich die App-Rolle; eine Anmeldung über External ID wird nie `employee` oder `share_admin`.
- Die API prüft Anmeldeweg und Rolle zusammen (`api/src/platform/principal.ts`). Eine Rolle aus dem falschen Anmeldeweg zählt nicht. `accessOf` gibt nur Anmeldungen über den SQUER-Mandanten mit internen Rollen ein Recht; eine als Mitglied eingetragene externe Adresse wirkt deshalb nie.
- Die Routen der Static Web App sperren `/admin`, `/api/manage/*` und `/mail-redirect.html` (nur `share_admin`, `employee`) und `/api/me/*` (nur `guest`) zusätzlich, unabhängig von der Oberfläche.
- Der Link `/a/<id>` ist für Externe und Interne derselbe ([S-30](03-ENTSCHEIDUNGEN.md)); die Seite selbst ist eine leere Hülle ohne Daten. Die Rollenbindung bleibt getrennt: Externe öffnen nur über `/api/me/artifacts/{id}/open` (Freigabe), Interne nur über `/api/manage/artifacts/{id}/open` (`accessOf(...).view`). Keiner der beiden Endpunkte nimmt die andere Rolle an, weder in den Routen der Static Web App noch in der API (`api/tests/viewer.test.ts`).
- Die Anmeldeseite bietet zwei Wege an ([S-60](03-ENTSCHEIDUNGEN.md)): Einmalcode für Externe, SQUER-Anmeldung für Interne. Das ist nur Benutzerführung und gibt kein Recht: Die Rolle entsteht allein aus dem Anmeldeweg und dessen Claims. Wer den falschen Weg wählt, muss sich dort ausweisen und scheitert. Die Seite fragt keine Adresse ab; es steht nie eine Adresse in einer URL des Portals, auch nicht als `login_hint`.
- Nach der Anmeldung geht es zurück auf den geöffneten Link. Als Ziel setzt die Oberfläche nur Pfade, die ihr Router kennt (`web/src/lib/login.ts`, Tests in `web/tests/lib.test.ts` und `web/tests/login.test.ts`); fremde Hosts, `//host`, Abfragen und unbekannte Pfade fallen auf die Startseite zurück (kein Open Redirect). Dasselbe gilt für das Ziel nach dem Abmelden („Mit anderer Adresse anmelden“, `logoutUrl`).
- Die Function App beantwortet jeden Aufruf, der nicht über die Static Web App kommt, mit 401 (`functionAuth` in `infra/main.bicep`). Ausnahmen sind `/api/content` und `/api/content/*`, die keinen Anmeldekopf lesen, sowie `/api/mcp` und `/api/mcp/*`, das nur ein selbst geprüftes Entra-Token gelten lässt und den Kopf `x-ms-client-principal` nie liest. `infra/tests/infra.test.mjs` prüft, dass keine andere Route unter diesen Pfaden liegt. Die CD prüft das nach jeder Auslieferung.
- Externe können sich nicht selbst registrieren (Benutzerflow ohne Registrierung, [S-2](03-ENTSCHEIDUNGEN.md)). Konten legt nur die API beim Freigeben an. Dafür meldet sich die Identität `id-share` ohne Secret über eine föderierte Anmeldung an der App „SQUER Share Gastkonten“ an; deren Recht `User.ReadWrite.All` gilt nur im External-ID-Mandanten, der außer den Externen nur dessen Administratoren enthält. Im SQUER-Mandanten hat die App kein Recht.
- Unbekannte, deaktivierte, gelöschte und nicht freigegebene Artefakte antworten Externen gleich („nicht gefunden“); ebenso antworten die Verwaltung und der Betrachter Mitarbeitenden ohne Recht „ansehen“. So lassen sich IDs nicht ausprobieren. Die Seite „Kein Zugriff“ des Betrachters nennt deshalb keinen Grund ([S-61](03-ENTSCHEIDUNGEN.md)). Sie zeigt nur, was die Person selbst weiß: ihre angemeldete Adresse und den Link. „Zugriff anfragen“ ist ein `mailto:` ohne Empfänger; die Seite fragt dafür nichts bei der API ab und nennt weder Besitzer*in noch einladende Person (Test in `web/tests/login.test.ts`). Gesendet wird aus dem Mailprogramm der Person, nicht von SQUER Share.
- Die Liste der Externen ([S-62](03-ENTSCHEIDUNGEN.md)) enthält je Artefakt nur Angaben aus der eigenen Freigabe (Ablauf, wer eingeladen hat), aus den eigenen Aufrufen (zuletzt geöffnet) und aus dem Artefakt (letzter Upload). Freigaben, Einladungen und Aufrufe anderer Adressen fließen nicht ein (`api/tests/guestList.test.ts`).

**Seite „Benutzer“** ([S-51](03-ENTSCHEIDUNGEN.md)). Es gibt kein Verzeichnis aller Kunden oder Kolleg*innen. `GET /api/manage/overview/users` liest zuerst die Artefakte, die die angemeldete Person sehen darf (`accessOf` mit dem Workspace des Artefakts), und bildet die Personen nur aus deren Freigaben, Besitz und Mitgliedern; die Mitglieder eines Workspace kommen nur dazu, wenn die angemeldete Person selbst zu diesem Workspace gehört oder Admin ist (dieselbe Regel wie in den Details eines Artefakts); Adressen, Titel und Aufrufe anderer Artefakte verlassen die API nicht. Die Sammel-Aktionen unter `/api/manage/people/…` nehmen die Adresse im Body entgegen (nie in der URL), prüfen je Artefakt das Recht samt Workspace („teilen“ für Freigaben; Besitz, Admin oder „Bearbeiten“ im Workspace für Mitglieder; Mitgliedschaften im Workspace selbst ändern sie nie) und rufen dieselben Funktionen wie die Einzelaktion auf. Was die Person sieht, aber nicht ändern darf, bleibt unverändert und wird als `skipped` gezählt; was sie nicht sieht, wird weder geändert noch gezählt, die Antwort verrät also nichts über fremde Artefakte. Alle Routen liegen hinter `/api/manage/*` (Rollen `share_admin`, `employee` über den SQUER-Mandanten); Externe erhalten 403. Tests: `api/tests/overview.test.ts`, `api/tests/people.test.ts`, mit Workspaces `api/tests/usersWorkspaces.test.ts`.

**Verlauf** ([S-70](03-ENTSCHEIDUNGEN.md)). Den Verlauf eines Artefakts liest, wer es ansehen darf: dasselbe Recht „ansehen“ aus `accessOf`, das schon Freigaben und Aufrufe in „Aufrufe & Verlauf“ schützt, mit dem Workspace des Artefakts. Wer das Recht nicht hat, bekommt „nicht gefunden“, wie bei einer unbekannten ID; im Papierkorb gilt, wer wiederherstellen darf. Den Verlauf eines Workspace lesen nur seine Mitglieder und Admins (`workspaceLevel`). Externe erreichen die Routen nicht (`/api/manage/*`), und `accessOf` gibt ihnen kein Recht, auch nicht mit aktiver Freigabe oder mit einer internen Rolle aus dem falschen Anmeldeweg. Der Verlauf lässt sich über die API nur lesen; Einträge entstehen ausschließlich in den Services als Folge einer erlaubten Änderung, mit der Adresse aus der Anmeldung, nie aus einer Eingabe. Der Wert `after` wird gegen ein festes Muster geprüft, bevor er den Speicher erreicht. Tests: `api/tests/activity.test.ts`.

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

## 2a. Prüfbericht beim Hochladen

Jede hochgeladene Fassung wird in der API geprüft, egal auf welchem Weg sie kommt: Verwaltung, Connector oder Export des Skills ([S-32](03-ENTSCHEIDUNGEN.md)). **Der Bericht ist ein Hinweis für die hochladende Person, kein Schutz.** Er lehnt nichts ab, verändert keine Datei und entscheidet nicht, was ausgeliefert wird. Der Schutz bleibt allein die Sandbox aus §2: Was der Bericht übersieht, läuft trotzdem ohne Zugriff auf Portal, Sitzung und Netz.

- **Regeln** als reine Funktion `inspectFile` (`api/src/domain/inspect.ts`, HTML in `inspectHtml.ts`), nur Textsuche, kein Parser. Jeder Befund hat eine Stufe (`ok`, `note`, `warning`), einen festen Code (`api/src/domain/findings.ts`) und höchstens ein kurzes Detail (Servername, Adresse, erkannter Typ; nie Dateiinhalt, höchstens 160 Zeichen). Das Urteil einer Fassung ist die schlechteste Stufe.
- **Alle Typen:** Der Anfang der Datei muss zur Endung passen (PDF `%PDF-`, PNG, JPEG, WebP, SVG, HTML als Text). Passt er nicht: Warnung `type_mismatch`. Der Content-Host liefert weiter nach der Endung mit `X-Content-Type-Options: nosniff` aus; eine falsch benannte Datei wird also nicht als etwas anderes ausgeführt, sondern nicht oder falsch angezeigt.
- **HTML:** dieselben Regeln wie `skill/squer-share-export/scripts/check_export.py`. Warnung: Sprache passt nicht zur Fassung, Verweis auf eine eigene Datei, Skript oder Stil von einem Server außerhalb der CSP, fremdes `<iframe>`, Browser-Speicher, Funktionen von Claude, fehlender Viewport in einer Handy-Fassung. Hinweis: fehlendes Dokumentgerüst (Doctype, `lang`, Zeichensatz, Viewport, Titel), Netzwerkzugriffe (`fetch`, XHR, WebSocket … – im Portal blockiert), Formular mit `action`, externe Bilder mit ihren Servern, Bibliothek ohne genaue Version, feste Breiten in der Handy-Fassung, automatische Weiterleitung.
- **Eine Quelle für die erlaubten Server:** Die Prüfung und die CSP des Content-Hosts lesen dieselbe Liste `ARTIFACT_CDNS` (`api/src/domain/content.ts`); ein Test vergleicht auch die Liste im Prüfskript des Skills damit.
- **Bildquellen bleiben offen:** `img-src` und `media-src` erlauben weiter jedes `https:`. Externe Bilder sind nur ein Hinweis mit den Servernamen (das Bild kann verschwinden; der fremde Server erfährt von jedem Aufruf die IP-Adresse der betrachtenden Person, wegen `Referrer-Policy: no-referrer` aber nicht die Adresse des Artefakts).
- **SVG:** Hinweis bei Skripten, `on…`-Attributen und Verweisen auf fremde Server. **PDF:** Hinweis bei `/JavaScript` und `/OpenAction` im unkomprimierten Teil der Datei.
- **Sichtbarkeit:** Den Bericht sehen nur Interne mit Recht „ansehen“ (Details des Artefakts, Liste nur mit Urteil, Antwort von `upload_version`). Externe sehen ihn nie.

Grenzen: Die Suche ist bewusst einfach. Sie meldet auch Treffer in Kommentaren oder Texten (z. B. das Wort `localStorage` in einer eingebetteten Bibliothek, die es nie aufruft), und sie übersieht, was zusammengesetzt, verschleiert oder in komprimierten PDF-Objekten steht. „Keine Auffälligkeiten“ heißt deshalb nicht „geprüft und sicher“, und der Bericht ersetzt nicht den Blick in die Vorschau. Fassungen, die vor dem Bericht hochgeladen wurden, gelten als „nicht geprüft“, bis sie ersetzt werden; es gibt keine nachträgliche Prüfung des Bestands.

## 2b. Frühere Dateien

Der Verlauf je Fassung ([S-73](03-ENTSCHEIDUNGEN.md) bis [S-75](03-ENTSCHEIDUNGEN.md)) ändert nichts an dem, was Externe sehen: Sie bekommen immer nur die aktuelle Datei.

- **Rechte:** Liste, Ansehen und Wiederherstellen prüfen `accessOf(...).edit` (`api/src/services/fileHistory.ts`). Wer das Artefakt nur ansehen oder teilen darf, bekommt „verboten“, alle anderen und alle Externen „nicht gefunden“. Die Routen liegen unter `/api/manage/*`, das die Static Web App für Externe sperrt; `accessOf` gibt Externen zusätzlich nie ein Recht, auch nicht mit einer Freigabe oder einem Mitgliedseintrag. Im Papierkorb ist der Verlauf zu. Ein Eintrag gilt nur zusammen mit seinem Artefakt: die ID einer früheren Datei unter einem anderen Artefakt antwortet „nicht gefunden“.
- **Auslieferung:** Frühere Dateien liegen nicht unter dem Namen einer Fassung, sondern unter `artifacts/<id>/earlier/<eintrag>`. Der Content-Host liefert eine solche Datei nur auf ein Ticket, das sie ausdrücklich nennt (`earlierFileId`) **und** den Zweck `preview` hat; ein Ticket mit Zweck `view` (Externe) mit diesem Feld liefert nichts. Solche Tickets stellt nur `previewEarlierFile` aus, nach der Prüfung auf „bearbeiten“. `openArtifact` für Externe setzt das Feld nie.
- **Derselbe Schutz wie jede Datei:** Auch eine frühere Datei läuft nie im Origin des Portals. Sie erscheint im Rahmen mit Sandbox, kommt vom Content-Host mit dessen CSP und über ein Einmal-Ticket mit denselben Fristen (§2); die Oberfläche holt es beim Öffnen des Dialogs und schreibt es nur in das `src` des Rahmens.
- **Wiederherstellen** wirkt wie ein Upload: Externe mit aktiver Freigabe sehen die wiederhergestellte Datei beim nächsten Öffnen. Deshalb fragt die Oberfläche vorher nach, und der Connector weist Claude an, die Person zu fragen. Der Prüfbericht der Datei bleibt der vom damaligen Upload.
- **Grenze von 10:** Die älteste frühere Datei einer Fassung wird entfernt, wenn eine elfte dazukommt, Eintrag und Datei. Die Versionierung des Speicherkontos hält überschriebene Stände der aktuellen Datei weiter bis zur endgültigen Löschung des Artefakts; an sie kommt man nur mit Rechten am Speicherkonto, nicht über Portal oder Connector.

Tests: `api/tests/fileHistory.test.ts`.

## 3. Mail

Die API hat kein Mailrecht. Eingeladen wird aus dem Browser der angemeldeten Person mit deren delegiertem `Mail.Send`; das Token liegt nur im Session-Speicher dieses Tabs. Vor dem Senden prüft die Oberfläche, dass das Microsoft-Konto dieselbe Adresse hat wie die Anmeldung.

## 3a. Connector (MCP)

- Nur delegierte Tokens einer Person: App-only-Tokens haben keinen Scope und werden abgewiesen. Geprüft werden Signatur (Schlüssel des SQUER-Mandanten), Aussteller, Zielgruppe, Lebensdauer, Mandant und Scope `Share.Manage`; die App-Rolle `Share.Admin` macht die Person zum Admin, sonst ist sie `employee` (`api/src/domain/mcpAuth.ts`, Tests in `api/tests/mcp.test.ts` und `api/tests/rights.test.ts`). Externe haben kein Token des SQUER-Mandanten.
- Ruft ein Browser auf, muss sein Origin in `MCP_ALLOWED_ORIGINS` stehen (Schutz vor DNS-Rebinding und fremden Seiten).
- Die Werkzeuge prüfen über `accessOf` dieselben Rechte wie die Verwaltung und haben keine zum Einladen; neue Freigaben entstehen nur mit der Einladung in der Verwaltung. Jede Änderung trägt die Adresse der Person; jeder Werkzeugaufruf steht im Log der Function App.
- Inhalte, die Claude hochlädt, laufen wie jedes Artefakt in der Sandbox des Content-Hosts.
- Workspaces verwalten ([S-77](03-ENTSCHEIDUNGEN.md)): Die Werkzeuge für Workspaces, Ordner, Mitglieder und Verschieben rufen dieselben Funktionen auf wie die Verwaltung (`api/src/services/workspaces.ts`) und prüfen damit dieselben Rechte (`workspaceLevel`, `accessOf`): ohne Mitgliedschaft „nicht gefunden“, ohne „Bearbeiten“ „forbidden“; Externe bekommen nie etwas. Kein Werkzeug lädt Externe ein, legt eine Freigabe an oder sendet Mail (`api/tests/workspaceTools.test.ts` prüft die Liste der Werkzeuge darauf). Als Mitglied nimmt der Connector nur Adressen der internen Domains an ([S-78](03-ENTSCHEIDUNGEN.md)); das verhindert Fehleingaben, das Recht entsteht weiter nur aus der Anmeldung über den SQUER-Mandanten. Entfernen eines Mitglieds und Löschen eines Ordners sind als destruktiv markiert; davor und vor dem Verschieben fragt Claude nach. Verschieben ändert, wer ein Artefakt intern sieht (die Mitglieder des Ziels); externe Freigaben bleiben unverändert.
- Der Standard-Ablauf eines Workspace ([S-76](03-ENTSCHEIDUNGEN.md)) ist eine Vorauswahl, kein Schutz: Wer teilen darf, kann für die einzelne Freigabe weiter jede Dauer wählen, auch unbefristet.

## 4. Datenschutz

Gespeichert werden E-Mail-Adressen der Empfänger, Zeitpunkte ihrer Aufrufe, wer wann eingeladen hat und die Adressen interner Mitglieder. Externe sehen in ihrer Liste die Adresse der SQUER-Person, die ihnen das Artefakt freigegeben hat ([S-62](03-ENTSCHEIDUNGEN.md)); in der Regel kennen sie sie als Absender*in der Einladung. Die Adresse, die jemand auf der Anmeldeseite eingibt, wird vom Portal nicht gespeichert. Ersetzte und entfernte Dateien bleiben als frühere Dateien am Artefakt, höchstens 10 je Fassung, mit der Adresse der Person, die sie hochgeladen und die sie ersetzt hat ([S-73](03-ENTSCHEIDUNGEN.md)). Gelöschte Artefakte liegen 30 Tage im Papierkorb; danach löscht die Timer-Function `purgeTrash` (täglich 02:30 UTC) Datensatz, Freigaben, Einladungen, Aufrufe, Tickets, frühere Dateien und alle Dateiversionen ([S-9](03-ENTSCHEIDUNGEN.md)). Gelöschte Blobs hält die Soft-Delete-Einstellung des Speicherkontos noch bis zu 30 Tage (`deleteRetentionPolicy` in `infra/main.bicep`). Für Aufrufe noch bestehender Artefakte gibt es keine automatische Löschung ([S-29](03-ENTSCHEIDUNGEN.md)). External ID speichert die Konten der Externen im eigenen Mandanten, getrennt vom SQUER-Mandanten.

Der Verlauf ([S-72](03-ENTSCHEIDUNGEN.md)) speichert je Änderung die Adresse der handelnden internen Person und, wo es eine gibt, die Adresse der betroffenen Person (Empfänger*in einer Freigabe oder Einladung, internes Mitglied, Besitzer*in), dazu Zeitpunkt, Art, Stufen, Ablaufdaten und Namen von Dateien, Ordnern und Workspaces. Er enthält keine Inhalte, keine Titel oder Beschreibungen und keine IP-Adressen. `purgeTrash` löscht ihn zusammen mit dem Artefakt; der Verlauf eines Workspace verschwindet, wenn jemand den Workspace löscht. Externe sehen den Verlauf nie.

## 5. Bekannte Grenzen

- Wer ein Artefakt sehen darf, kann es speichern, abfotografieren oder weitergeben. Freigaben steuern den Zugang, nicht die Verbreitung.
- Größe des Uploads: Ob die Static Web App 25 MB an die API durchreicht, ist bei der Abnahme zu prüfen ([02 §6](02-BETRIEB.md)).
