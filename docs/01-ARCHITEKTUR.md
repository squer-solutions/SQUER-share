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
| `api/src/domain` | reine Regeln: Rollen aus Claims, Gültigkeit von Freigaben, Wahl der Fassung (`variants.ts`), erlaubte Dateitypen, Header des Content-Hosts; `ports.ts` |
| `api/src/services` | `guest.ts` (Liste, Öffnen mit Wahl der Fassung, Ticket und Aufruf), `admin.ts` (Artefakte, Fassungen, Freigaben, Ablauf, Widerruf, Einladungsprotokoll, Vorschau), `overview.ts` (Externe, Interne), `content.ts` (Ticket → Datei) |
| `api/src/store` | `azureStore.ts` (Tables und Blob mit verwalteter Identität), `memoryStore.ts` (Tests, lokal) |
| `api/src/functions` | dünne HTTP-Routen; Eingaben per zod (`api/src/contracts`) |
| `web/src` | React-Oberfläche; `pages/` Portal und Verwaltung, `lib/mail.ts` Versand über Graph, `i18n/` Texte DE/EN |
| `web/staticwebapp.config.template.json` | Anmeldung, Routenrechte, CSP; `scripts/render-swa-config.mjs` setzt die Werte beim Ausliefern |
| `web/demo/` | klickbare Demo: die echte Oberfläche mit den echten Services der API auf einem Speicher im Browser, ohne Netz; ersetzt nur Router, Mailversand und Portal-Adresse. Nie Teil des Produktiv-Builds |
| `infra/` | Bicep, `deploy.sh`, statische Prüfungen |

## 3. Abläufe

**Hochladen.** Eine Person mit `share_admin` legt ein Artefakt an, mit Titel und Beschreibung auf Deutsch und optional auf Englisch. Je Artefakt gibt es bis zu vier **Fassungen**: Deutsch oder Englisch, jeweils für Desktop oder Handy ([S-15](03-ENTSCHEIDUNGEN.md)). Jede Fassung ist eine eigene Datei, die sich einzeln ersetzen oder entfernen lässt. Den Dateityp bestimmt der Dateiname, nicht der Browser.

**Einladen.** Eingeladen wird in einem Schritt ([S-16](03-ENTSCHEIDUNGEN.md)): E-Mail-Adresse und Zugriffsdauer eingeben (7, 30 oder 90 Tage, bis zu einem Datum oder unbefristet), dann zeigt die Verwaltung Betreff und Text auf Deutsch oder Englisch. Die Person ändert sie bei Bedarf und klickt auf „Freigeben und aus meinem Postfach senden“. Dann geschieht der Reihe nach:
1. Die API legt die Freigabe für die Adresse an.
2. Der Browser holt per MSAL ein Token mit `Mail.Send` (delegiert) für genau das angemeldete Konto und sendet über `POST /me/sendMail`. Die Mail liegt danach in den Gesendeten Elementen dieser Person.
3. Die API protokolliert die Einladung.

Scheitert der Versand, bleibt die Freigabe bestehen und ist als „freigegeben, Mail nicht gesendet“ markiert; „Erneut einladen“ wiederholt den Versand. Externe müssen **nirgends angelegt werden**: Bei der ersten Anmeldung mit dem Einmalcode legt External ID ihr Konto selbst an ([S-2](03-ENTSCHEIDUNGEN.md)). Je Adresse und Artefakt gibt es höchstens eine aktive Freigabe; eine erneute Einladung derselben Adresse ändert nur den Ablauf. Der Ablauf lässt sich ändern, auch auf unbefristet. Ein Widerruf ist endgültig und wirkt sofort.

**Ansehen.** Externe öffnen den Link `https://<portal>/a/<id>` und melden sich mit E-Mail und Einmalcode an. Die Liste zeigt nur aktive Freigaben ihrer Adresse, mit Titel und Beschreibung in der Sprache ihrer Oberfläche. Beim Öffnen schickt die Oberfläche die Sprache und die Geräteart (Handy bis 640 px Breite). Die API wählt die passende Fassung: zuerst die genaue, dann dieselbe Sprache in der anderen Ansicht, dann die andere Sprache in derselben Ansicht. Sie prüft die Freigabe, protokolliert den Aufruf mit der Fassung und gibt ein Ticket aus (10 Minuten gültig). Sprache und Ansicht lassen sich umschalten, soweit Fassungen vorhanden sind. Eine Handy-Fassung auf einem großen Bildschirm erscheint in einem Rahmen in Handy-Breite. Der Content-Host prüft bei jeder Auslieferung die Freigabe erneut, damit ein Widerruf und ein Archivieren sofort wirken.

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
