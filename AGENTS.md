# AGENTS.md – Arbeitsregeln für Codex und Claude Code

Projekt: **SQUER Share**. Ein eigener, vom SQUER Board getrennter Bereich in Azure, in dem SQUER Artefakte (HTML aus Claude, PDFs, Bilder) für Kunden und andere Externe bereitstellt. Statt PDFs zu versenden, schickt SQUER einen Link; Externe melden sich mit ihrer E-Mail-Adresse und einem Einmalcode an und sehen nur, was ihnen freigegeben ist. Alle Mitarbeitenden laden hoch, teilen intern mit Rechten, geben frei und laden aus ihrem eigenen Postfach ein; Admins sehen alles. Owner: Johannes Sieder. Einstieg in die Doku: [docs/README.md](docs/README.md). Entscheidungen und offene Punkte stehen ausschließlich in [docs/03-ENTSCHEIDUNGEN.md](docs/03-ENTSCHEIDUNGEN.md); vor jeder Umsetzung dort nachsehen. Jede Änderung ergänzt das zuständige Dokument; Überholtes wird gelöscht, der Git-Verlauf ist das Archiv.

## Unverhandelbar

- **Jeder Azure- oder Entra-Befehl, der Rechte, Rollen, Freigaben, Identitäten oder Secrets ändert, wird Johannes vorher einzeln gezeigt** und erst nach seinem Ja ausgeführt. Dasselbe gilt für das Anlegen von Mandanten, App-Registrierungen, DNS-Einträgen und für jede destruktive Änderung. Lesende Befehle (`show`, `list`, `what-if`) sind frei.
- **Merges nach `main` nur nach Johannes' Ja.** Agenten arbeiten auf Branches und erstellen Draft-PRs. Hat Johannes den Merge ausdrücklich beauftragt und ist das CI grün, darf der Agent mergen. Ausgeliefert wird nur durch die CD (`.github/workflows/deploy.yml`), nie von Hand.
- **Keine Secrets** im Code, in Parametern, in Logs oder in Chat-Ausgaben. Secrets nur im Key Vault.
- **Getrennt vom Board.** Eigene Ressourcengruppe, eigene Identitäten, eigene Domain. Keine Verbindung zu Daten, Postfächern oder Rechten des SQUER Boards.
- **Externe sehen nur, was ihrer verifizierten E-Mail-Adresse freigegeben ist.** Die Prüfung steht in der API (`api/src/services`) **und** in den Routen der Static Web App, nie nur in der Oberfläche. Eine Rolle gilt nur zusammen mit ihrem Anmeldeweg: `share_admin` und `employee` nur über den SQUER-Mandanten, `guest` nur über External ID. **Externe dürfen nur lesen, immer.**
- **Rechte je Artefakt nur über `accessOf`** (`api/src/domain/access.ts`). Jede Funktion der Verwaltung und jedes Werkzeug des Connectors prüft darüber; ohne Recht „ansehen“ antwortet die API „nicht gefunden“.
- **Artefakte laufen nie im Origin des Portals.** Ausgeliefert wird nur über den Content-Host mit kurzlebigem Ticket, CSP-Sandbox ohne `allow-same-origin` und ohne ausgehende Verbindungen ([docs/04-SICHERHEIT.md](docs/04-SICHERHEIT.md)).
- **Die API sendet keine Mails und hat kein Mailrecht.** Einladungen sendet die angemeldete Person aus ihrem eigenen Postfach, nach Sicht auf den exakten Text – im Browser oder über ihren eigenen Mail-Connector in Claude ([S-83](docs/03-ENTSCHEIDUNGEN.md)).
- **Das System löscht nur den Papierkorb von selbst:** „Löschen“ verschiebt in den Papierkorb, nach 30 Tagen löscht die Timer-Function `purgeTrash` endgültig ([S-9](docs/03-ENTSCHEIDUNGEN.md)). Sonst wird nichts automatisch gelöscht; Archivieren nimmt nur offline.
- **Infrastruktur nur über `infra/` (Bicep)**, keine Portal-Klicks; vor `apply` immer What-if.

## Struktur und Befehle

| Was | Wo / Wie |
|---|---|
| API bauen und testen | `cd api && npm run typecheck && npm test && npm run build` |
| Web bauen und testen | `cd web && npm run typecheck && npm test && npm run build` |
| Lokal | API: `cp api/local.settings.example.json api/local.settings.json && cd api && npm start`; Web: `cd web && npm run dev` |
| Klickbare Demo mit Beispieldaten (eine HTML-Datei) | `cd web && npm run build:demo` → `web/dist-demo/squer-share-demo.html` |
| Claude-Skill prüfen und packen | `python3 -I scripts/test_check_export.py`, `scripts/build-skill.sh` → `dist-skill/squer-share-export.zip` |
| Infrastruktur prüfen | `node --test infra/tests/infra.test.mjs scripts/render-swa-config.test.mjs`, `infra/deploy.sh whatif` |
| Links der Doku prüfen | `python3 scripts/check-doc-links.py` |
| Aufbau | [docs/01-ARCHITEKTUR.md](docs/01-ARCHITEKTUR.md) |
| Einrichtung und Betrieb | [docs/02-BETRIEB.md](docs/02-BETRIEB.md) |

## Konventionen

- TypeScript strict, ESM, Node 22. Code, Bezeichner und Kommentare Englisch; Doku Deutsch; Oberfläche Deutsch und Englisch, Texte nur als Schlüssel in `web/src/i18n/de/` und `web/src/i18n/en/`.
- Schichten der API: `domain` (reine Funktionen, `ports.ts`) → `services` (nur über Ports) → `store` (Azure) → `functions` (dünn, Eingaben per zod in `contracts/`).
- Kleine, lesbare Dateien. Kein `any`, kein `as unknown as` im Produktivcode.
- Branches `feat/ fix/ infra/ docs/`, Conventional Commits, PR gegen `main` mit grünem CI. Im PR: Ergebnis, Tests mit Grenzen, offene Abnahmen, Rollback.

## Umgebung

- Azure: Abonnement `70f47921-e885-489b-9253-a95ea072228d`, Ressourcengruppe `SQUER_SHARE` (noch anzulegen), Mandant SQUER `db875e60-f00f-4cf6-a89a-482b619b6d41`, External-ID-Mandant noch anzulegen. Vor Deploys `az account show` prüfen.
