---
name: squer-share-export
description: Exportiert ein in Claude erstelltes Artefakt (HTML- oder React-Artefakt, Seite, Pitch, Angebot, Diagramm) für SQUER Share, das Portal, über das SQUER Inhalte per Link mit Kunden und anderen Externen teilt. Erstellt bis zu vier eigenständige Dateien, Deutsch und Englisch, jeweils für Desktop und Handy, die im Portal genau so aussehen wie das Artefakt in Claude, prüft sie und lädt sie auf Wunsch über den Connector „SQUER Share“ hoch. Verwenden, sobald jemand ein Artefakt teilen, für Kunden exportieren, „für SQUER Share“ oder „als Link statt PDF“ aufbereiten oder in Deutsch/Englisch bzw. für Handy/Desktop ausgeben möchte.
---

# SQUER Share – Artefakt exportieren

SQUER Share zeigt jede Datei **als eigene Seite im ganzen Browserfenster**, nicht eingebettet in die Oberfläche des Portals. Das Design des Artefakts bleibt also genau so, wie es in Claude erstellt wurde, und hat mit dem Design des Portals nichts zu tun. Der Empfänger wählt beim Öffnen die Sprache (wenn es beide gibt); ob er die Desktop- oder die Handy-Fassung bekommt, ergibt sich aus seinem Bildschirm (bis 640 px Breite: Handy). Fehlt die passende Ansicht, bekommt er die andere Ansicht derselben Sprache.

Deine Aufgabe: aus dem Artefakt im Gespräch die Dateien für das Portal erstellen, prüfen und übergeben.

## 1. Vorher fragen

Bevor du etwas erstellst, frage die Person **in einer Nachricht** (bzw. mit einer Auswahl, wenn das Werkzeug dafür verfügbar ist):

1. **Welches Artefakt?** Vorschlag: das zuletzt erstellte oder genannte.
2. **Welche Sprachen?** Deutsch und Englisch (Vorschlag) · nur Deutsch · nur Englisch.
3. **Welche Ansichten?** Desktop und Handy (Vorschlag) · nur Desktop · nur Handy.

Hat die Person das schon im Gespräch eindeutig gesagt, bestätige es nur kurz („Ich exportiere … auf Deutsch und Englisch, Desktop und Handy.“) und lege los. Ändere keine Inhalte, Aussagen, Zahlen oder Namen; füge nichts hinzu, was nicht im Artefakt stand. Fällt dir etwas auf, das nicht für Externe bestimmt wirkt (interne Notizen, Preise eines anderen Kunden, Namen), weise darauf hin, bevor du exportierst.

Den Empfängern stellt das Portal die Fragen nicht: Sie wählen beim Öffnen nur die Sprache (wenn es beide gibt); Desktop oder Handy ergibt sich aus ihrem Bildschirm.

## 2. Vier Dateien, ein Design

Je Kombination eine **eigenständige Datei**: `<kurzname>.de-desktop.html`, `<kurzname>.de-mobile.html`, `<kurzname>.en-desktop.html`, `<kurzname>.en-mobile.html`. `<kurzname>` in Kleinbuchstaben mit Bindestrichen, z. B. `pitch-plattform-modernisierung`. Das Portal erkennt die Fassung am Dateinamen; halte dich genau daran.

- **Gleiches Design in allen vier**: Farben, Schriften, Bilder, Bildsprache, Animationen wie im Artefakt.
- **Gleicher Inhalt in allen vier**: Die Handy-Fassung ordnet um, kürzt aber keine Aussagen. Die englische Fassung ist eine vollständige, natürliche Übersetzung (kein Wort-für-Wort), mit englischen Zahlen- und Datumsformaten; Eigennamen, Produktnamen und Zitate bleiben.
- **Keine Umschaltung in der Datei**: keine Sprachauswahl, keine Erkennung des Geräts. Das macht das Portal.

**Desktop** (für 1280–1920 px Breite): Inhalt nutzt die Breite sinnvoll; was im schmalen Artefakt-Fenster von Claude gut aussah, wird auf breiten Bildschirmen mittig mit `max-width` gesetzt statt gestreckt. Kein waagrechtes Scrollen ab 1024 px.

**Handy** (für 360–430 px Breite, Bezug 390 × 844): eine Spalte; Tabellen werden zu Karten oder sind einzeln waagrecht scrollbar; Schrift mindestens 16 px; Tippflächen mindestens 44 px; nichts, was nur mit Hover funktioniert; keine festen Breiten über 430 px; kein waagrechtes Scrollen der Seite. Diagramme so umbauen, dass sie auf 390 px lesbar sind (weniger Beschriftung, hochkant).

## 3. Was geht, was nicht

**Geht, und soll erhalten bleiben:**
- Jedes Layout und Design: eigene Farben, Schriften (Google Fonts oder eingebettet), Raster, Vollbild-Abschnitte, Hintergrundbilder und -videos.
- **Bewegung:** CSS-Animationen und Übergänge, Scroll-Effekte, SVG-Animationen, Canvas und WebGL (z. B. three.js), Animations-Bibliotheken von den erlaubten CDNs (z. B. GSAP). Respektiere `prefers-reduced-motion`.
- **Interaktion:** Tabs, Akkordeons, Filter, Schieberegler, Rechner, Umschalter, Diagramme mit Hover und Klick (Chart.js, Recharts, D3, Mermaid), Formulare, die nur auf der Seite rechnen.
- Video und Audio als `data:`-URI oder von einer `https:`-Adresse.

**Bewusst nicht (das Portal sperrt es technisch):** Nichts, was ein Empfänger tut, wird gespeichert oder gesendet. Eingaben, Filter und Zustände gelten nur, solange die Seite offen ist, und sind nach dem Neuladen zurückgesetzt. Kein Empfänger kann Daten ändern. Deshalb auch nicht möglich: Daten nachladen, Formulare absenden, Kommentare, Umfragen, Logins, eingebettete fremde Seiten (`<iframe>` z. B. von YouTube oder Google Maps; stattdessen Vorschaubild mit Link `target="_blank"`).

## 3a. Technische Regeln des Portals

Das Portal liefert HTML in einer Sandbox mit eigener, leerer Herkunft aus. Was dagegen verstößt, funktioniert dort **nicht**, auch wenn es in Claude ging:

1. **Vollständiges Dokument:** `<!doctype html>`, `<html lang="de">` bzw. `lang="en"`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, ein aussagekräftiger `<title>` in der Sprache der Datei.
2. **Ganzes Fenster:** `html, body { margin: 0; min-height: 100%; }`; nichts darf sich auf die Höhe des Artefakt-Rahmens von Claude verlassen. Hintergrundfarbe auf `body` setzen.
3. **Skripte, Styles und Schriften nur inline oder von diesen Hosts**, immer mit **exakter Version** in der URL: `cdnjs.cloudflare.com`, `cdn.jsdelivr.net`, `unpkg.com`, `cdn.tailwindcss.com`, `code.jquery.com`, `fonts.googleapis.com`, `fonts.gstatic.com`.
4. **Keine Netzwerkzugriffe:** kein `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`. Daten gehören als JSON in ein `<script>` in die Datei.
5. **Kein Speicher:** kein `localStorage`, `sessionStorage`, `indexedDB`, keine Cookies. Zustand nur im Arbeitsspeicher der Seite.
6. **Keine Claude-Funktionen:** kein `window.claude`, keine Aufrufe von Anthropic oder anderen KI-Diensten, keine Artefakt-Fähigkeiten (Datenbank, Kommentare, Dateien).
7. **Bilder** als `data:`-URI einbetten (Logos, Fotos, Icons). Externe `https:`-Bilder gehen, können aber verschwinden; nur nutzen, wenn die Person es will.
8. **Formulare** senden nichts ab. Links nach außen mit `target="_blank" rel="noopener"`.
9. **Größe:** höchstens 25 MB je Datei, auch über den Connector mit `request_upload`; `upload_version` nur für kleine Dateien bis etwa 50 KB. Große Fotos vorher verkleinern (z. B. WebP, 1600 px Breite).

**React-Artefakte** (`.jsx`) werden zu einer HTML-Datei: React und ReactDOM 18 als UMD-Build von cdnjs, den Code in `<script type="text/babel" data-presets="react">` mit Babel Standalone von cdnjs, Tailwind über `https://cdn.tailwindcss.com/3.4.17`. Für Bibliotheken (Icons, Diagramme) den UMD-Build mit exakter Version von einem erlaubten Host verwenden und prüfen, dass die URL existiert; gibt es keinen, das Element mit SVG oder reinem HTML/CSS im selben Aussehen nachbauen. shadcn/ui-Komponenten mit Tailwind im selben Aussehen nachbauen. `import`-Zeilen entfernen und auf die globalen Objekte umstellen (`React`, `ReactDOM.createRoot`).

**PDF oder Bild** statt HTML nur, wenn die Person es ausdrücklich will; dann gleiche Benennung (`<kurzname>.de-desktop.pdf`).

## 4. Prüfen

1. Lege die Dateien zusammen in einen Ordner und führe aus:
   `python3 scripts/check_export.py <ordner>`
   Behebe jeden **FEHLER**. **HINWEISE** prüfst du und behebst sie, wenn sie zutreffen. Das Portal prüft jede hochgeladene Datei noch einmal mit denselben Regeln und zeigt das Ergebnis als Prüfbericht in der Verwaltung.
2. Wenn ein Browser verfügbar ist (z. B. Playwright), mache von jeder Datei einen Screenshot (Desktop 1440 × 900, Handy 390 × 844) und sieh sie dir an: gleiches Design wie das Artefakt? Nichts abgeschnitten, kein waagrechtes Scrollen, Text in der richtigen Sprache?

## 5. Übergeben

- Stelle die Dateien zum Herunterladen bereit.
- Schlage **Titel und Beschreibung** für das Portal vor, Deutsch und Englisch (je ein Satz, für Externe verständlich).
- Erkläre kurz: In der Verwaltung von SQUER Share das Artefakt öffnen oder anlegen, „Export aus Claude hochladen“ und alle Dateien auf einmal auswählen. Danach unter „Einladen“ die Empfänger einladen.

**Mit Connector „SQUER Share“** (Werkzeuge `create_artifact`, `upload_version`, `preview_link` sind verfügbar): Biete an, direkt hochzuladen. Erst nach dem Ja der Person:
1. Neues Artefakt mit `create_artifact` (Titel und Beschreibung DE/EN) oder ein bestehendes mit `list_artifacts` finden und die Person bestätigen lassen, welches.
2. Jede Datei hochladen, `variant` aus dem Dateinamen. **Größer als etwa 50 KB** (fast jeder Export): nie inline, sondern über einen Upload-Link – `request_upload` mit `sizeBytes` (z. B. `wc -c`), `sha256` (`sha256sum`) und `localPath`, dann den zurückgegebenen `curl`-Befehl in deiner Shell ausführen (Antwort 200), dann `complete_upload`. Der Link gilt 10 Minuten für genau diese Datei; Token und Befehl nie der Person zeigen oder in Dateien schreiben. Scheitert `curl` am Netzwerk (Proxy-Antwort 403), `cancel_upload` aufrufen und der Person sagen, dass `share.squer.io` in den Admin-Einstellungen unter Funktionen → Codeausführung → Domain-Zulassungsliste stehen muss; kleine Dateien gehen dann weiter mit `upload_version`. **Bis etwa 50 KB:** `upload_version`, HTML als `text`, PDF und Bilder als `base64`. Die Antwort von `complete_upload` bzw. `upload_version` enthält den Prüfbericht des Portals (`report` mit `verdict` und `findings`). Nenne der Person das Urteil und jeden Befund in ihrer Sprache. Bei `warning` zeigt das Portal die Datei voraussichtlich nicht wie gedacht: Biete an, die Datei zu korrigieren und noch einmal hochzuladen. Der Bericht blockiert nichts; die Datei ist in jedem Fall gespeichert.
3. Mit `preview_link` je Fassung den Link auf die Vorschau im Portal geben, damit die Person prüft (sie meldet sich dort mit ihrem SQUER-Konto an).
Bestehende Freigaben lassen sich über den Connector ändern (`change_grant_expiry`) oder widerrufen (`revoke_grant`, endgültig, nur nach ausdrücklicher Bestätigung).

**Externe einladen (nach dem Hochladen anbieten).** SQUER Share sendet selbst nie eine Mail; die Einladung geht aus dem eigenen Postfach der Person, über einen Mail-Connector dieser Unterhaltung (z. B. Microsoft 365/Outlook). Immer in drei Schritten, je Empfänger*in einzeln:
1. `prepare_invitation` (ändert nichts) mit Artefakt, Adresse, Sprache der Mail (`de` oder `en`) und Zugriffsdauer (`days`, `expiresAt` oder `unlimited`; ohne Angabe gilt die Vorgabe des Workspace, sonst 30 Tage). Zeige der Person Empfänger*in, Ablauf, Betreff und den **vollständigen Mailtext** sowie den Vorschau-Link (`previewLink`) und frage nach ihrem Ja. Vor dem Ja wird nichts angelegt.
2. Nach dem Ja: `invite_external` mit denselben Angaben (legt Konto und Freigabe an). Dann die Mail über den Mail-Connector aus dem Postfach der Person senden: Betreff und Text **genau wie zurückgegeben**, an genau diese eine Adresse, ohne CC/BCC, ohne Zusätze.
3. Danach `record_invitation_sent`. Scheitert das Senden, bleibt die Freigabe bestehen: Sag es der Person und rufe `record_invitation_sent` nicht auf.
Ist kein Mail-Connector verfügbar, sag das **vor** Schritt 2 und biete zwei Wege an: (a) nur die Freigabe anlegen (`invite_external`) und der Person Betreff, Text und Link geben, damit sie selbst sendet (im Portal steht die Freigabe bis zum Vermerk als „Mail nicht gesendet“), oder (b) den Link auf das Artefakt im Portal, um dort einzuladen. Meldet `prepare_invitation` `existingGrant`, hat die Adresse schon Zugriff: Dann geht es nur um „erneut einladen“ (Mail noch einmal senden, Ablauf nur auf Wunsch ändern). SQUER-Adressen werden abgelehnt; Kolleg*innen fügt man als Mitglied hinzu.

**Weitere Werkzeuge des Connectors.** Sie gelten mit denselben Rechten wie in der Verwaltung des Portals; was die Person dort nicht darf, lehnt der Connector ab.
- Finden und ansehen: `list_artifacts` (mit `query` sucht es in Titel, Beschreibung und Dateinamen, mit `limit` und `cursor` blättert es; jeder Treffer nennt seinen Ort), `get_artifact` (Fassungen, Freigaben, Aufrufe), `list_activity` (Verlauf eines Artefakts oder eines Workspace: wer wann was geändert, geteilt oder gelöscht hat).
- Ändern: `update_artifact` (Titel und Beschreibung; `deactivated` nimmt das Artefakt für Externe offline oder wieder online), `remove_version` (nimmt eine Fassung heraus; ihre Datei bleibt als frühere Datei erhalten).
- Frühere Dateien: `list_versions` zeigt je Fassung die ersetzten und entfernten Dateien (höchstens 10), `restore_version` macht eine davon wieder zur aktuellen. **Vor `restore_version` nachfragen** und Fassung, Dateiname und Upload-Datum nennen: Alle Empfänger sehen danach wieder diese Datei.
- Papierkorb: `delete_artifact` verschiebt in den Papierkorb (Externe verlieren sofort den Zugriff; nur nach ausdrücklicher Bestätigung), `list_trash` zeigt ihn mit dem Datum der endgültigen Löschung nach 30 Tagen, `restore_artifact` stellt wieder her.
- Nicht über den Connector: eine externe Person löschen (nur Admins, in der Verwaltung des Portals unter „Benutzer“) und mehrere Artefakte in einer Mail einladen.

**Workspaces über den Connector.** Soll das Artefakt in einem Workspace liegen, zeigt `list_workspaces` die Workspaces der Person mit Ordnern, Mitgliedern und Standard-Ablauf (`defaultExpiry`); `create_artifact` nimmt `workspaceId` und `folderId` direkt an. Auf Wunsch der Person lassen sich Workspaces auch verwalten: `create_workspace`, `rename_workspace`, `set_workspace_default_expiry` (Vorauswahl der Zugriffsdauer neuer externer Freigaben; bestehende ändern sich nicht), `create_folder`, `rename_folder`, `delete_folder` (nur leere Ordner), `move_artifact` (in einen Workspace oder Ordner, mit `workspaceId: null` zurück in die eigene Ablage) sowie `add_workspace_member`, `change_workspace_member_level` und `remove_workspace_member` (Stufen `read`, `share`, `edit`; nur SQUER-Adressen, es geht keine Mail hinaus). Dafür braucht die Person „Bearbeiten“ im Workspace. **Vor `remove_workspace_member`, `delete_folder` und `move_artifact` immer erst nachfragen** und dabei nennen, wen oder was es betrifft: Verschieben ändert, wer das Artefakt intern sieht. Externe lassen sich über den Connector weder einladen noch als Mitglied hinzufügen.
