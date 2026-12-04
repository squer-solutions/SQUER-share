# Architektur

> **Status:** Gültig · Stand 04.12.2026 · Aufbau, Abläufe und Daten von SQUER Share.

## 1. Überblick

```
Externe ──(Mail + Einmalcode, Entra External ID)──┐
                                                  ▼
Mitarbeitende ──(SQUER-Mandant, App-Rolle)──▶ Static Web App  (Portal + /admin, Anmeldung, Routenrechte)
                                                  │ linked backend (nur über die SWA erreichbar)
                                                  ▼
                                             Function App  ── Table Storage (Artefakte, Freigaben, Aufrufe, Einladungen, Tickets)
                                                  │        └─ Blob Storage (Dateien, versioniert)
Browser (iframe) ◀── Content-Host ───────────────┘  /api/content/{ticket} unter dem eigenen Hostnamen der Function App

Mitarbeitende ──(MSAL im Browser, Mail.Send delegiert)──▶ Microsoft Graph /me/sendMail  (Einladung aus dem eigenen Postfach)
```

Alles liegt in einer eigenen Ressourcengruppe; es gibt keine Verbindung zum SQUER Board ([S-1](03-ENTSCHEIDUNGEN.md)).

## 2. Code

| Ordner | Inhalt |
|---|---|
| `api/src/domain` | reine Regeln: Rollen aus Claims, Gültigkeit von Freigaben, erlaubte Dateitypen, Header des Content-Hosts; `ports.ts` |
| `api/src/services` | `guest.ts` (Liste, Öffnen mit Ticket und Aufruf), `admin.ts` (Artefakte, Upload, Freigaben, Ablauf, Widerruf, Einladungsprotokoll, Vorschau), `content.ts` (Ticket → Datei) |
| `api/src/store` | `azureStore.ts` (Tables und Blob mit verwalteter Identität), `memoryStore.ts` (Tests, lokal) |
| `api/src/functions` | dünne HTTP-Routen; Eingaben per zod (`api/src/contracts`) |
| `web/src` | React-Oberfläche; `pages/` Portal und Verwaltung, `lib/mail.ts` Versand über Graph, `i18n/` Texte DE/EN |
| `web/staticwebapp.config.template.json` | Anmeldung, Routenrechte, CSP; `scripts/render-swa-config.mjs` setzt die Werte beim Ausliefern |
| `web/demo/` | klickbare Demo: die echte Oberfläche mit den echten Services der API auf einem Speicher im Browser, ohne Netz; ersetzt nur Router, Mailversand und Portal-Adresse. Nie Teil des Produktiv-Builds |
| `infra/` | Bicep, `deploy.sh`, statische Prüfungen |

## 3. Abläufe

**Freigeben.** Eine Person mit `share_admin` legt ein Artefakt an und lädt die Datei hoch. Den Dateityp bestimmt der Dateiname, nicht der Browser. Dann gibt sie es einer E-Mail-Adresse frei, für 7, 30 oder 90 Tage, bis zu einem Datum oder unbefristet. Je Adresse und Artefakt gibt es höchstens eine aktive Freigabe; eine zweite Freigabe ändert nur deren Ablauf. Der Ablauf lässt sich ändern, auch auf unbefristet. Ein Widerruf ist endgültig und wirkt sofort.

**Einladen.** Die Verwaltung schlägt Betreff und Text auf Deutsch oder Englisch vor. Die Person ändert sie bei Bedarf und klickt auf „Aus meinem Postfach senden“. Der Browser holt per MSAL ein Token mit `Mail.Send` (delegiert) für genau das angemeldete Konto und sendet über `POST /me/sendMail`. Die Mail liegt danach in den Gesendeten Elementen dieser Person. Erst danach protokolliert die API die Einladung. Weicht das Microsoft-Konto von der Anmeldung ab, wird nichts gesendet ([S-5](03-ENTSCHEIDUNGEN.md)).

**Ansehen.** Externe öffnen den Link `https://<portal>/a/<id>` und melden sich mit E-Mail und Einmalcode an. Die Liste zeigt nur aktive Freigaben ihrer Adresse für archivfreie Artefakte mit Datei. Beim Öffnen prüft die API die Freigabe, protokolliert den Aufruf und gibt ein Ticket aus (10 Minuten gültig). Mit diesem Ticket lädt der iframe die Datei vom Content-Host. Der Content-Host prüft bei jeder Auslieferung die Freigabe erneut, damit ein Widerruf und ein Archivieren sofort wirken.

## 4. Daten

| Tabelle | Partition | Inhalt |
|---|---|---|
| `artifacts` | `artifact` | Titel, Beschreibung, Datei, Typ, Größe, angelegt/geändert von, archiviert am |
| `grants` | `grant` | Artefakt, E-Mail, Ablauf (leer = unbefristet), angelegt von, widerrufen am/von |
| `views` | Artefakt-ID | Freigabe, E-Mail, Zeitpunkt |
| `invitations` | Artefakt-ID | Freigabe, E-Mail, gesendet am/von |
| `tickets` | `ticket` | Artefakt, Zweck (`view`/`preview`), E-Mail, Ablauf |

Dateien liegen als `artifacts/<id>/current` im Blob Storage. Durch die Versionierung bleibt jeder frühere Upload abrufbar. Freigaben und Artefakte liegen in je einer Partition. Das reicht für einige Tausend Einträge; darüber braucht es einen Index je E-Mail-Adresse ([S-6](03-ENTSCHEIDUNGEN.md)).
