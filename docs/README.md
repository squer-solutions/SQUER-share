# Dokumentation

> **Status:** Gültig · Stand 04.12.2026 · Einstieg und Landkarte. Jede Datei unter `docs/` ist hier genannt.

SQUER Share ist ein eigener, vom SQUER Board getrennter Bereich in Azure für Artefakte, die SQUER Kunden und anderen Externen bereitstellt ([S-1](03-ENTSCHEIDUNGEN.md)).

## Stand auf einen Blick

| Baustein | Stand im Code | Nächster Schritt |
|---|---|---|
| API (Freigaben, Ablauf, Widerruf, Aufrufe, Einladungsprotokoll, Content-Host) | gebaut, mit Tests gegen einen Speicher im Arbeitsspeicher | Abnahme nach Einrichtung |
| Oberfläche (Login, Liste, Betrachter im Portal, Verwaltung, Einladung aus dem eigenen Postfach, Übersichten) | gebaut | Abnahme nach Einrichtung |
| Prüfbericht beim Hochladen (Inhalt gegen Endung, Regeln des Content-Hosts; informiert, blockiert nicht, [S-32](03-ENTSCHEIDUNGEN.md)) | gebaut, mit Tests; gemeinsame Testfälle mit dem Prüfskript des Skills | Abnahme nach Einrichtung: Datei mit Warnung hochladen, Bericht in Verwaltung und Connector ansehen |
| Oberfläche (Login, Liste, Betrachter im Portal, Verwaltung, Einladung aus dem eigenen Postfach, Seite „Benutzer“) | gebaut | Abnahme nach Einrichtung |
| Claude-Skill `squer-share-export` (Export DE/EN × Desktop/Handy, Prüfskript) | gebaut, Prüfskript getestet | als Organisations-Skill bereitstellen ([02 §7](02-BETRIEB.md)) |
| Connector (MCP) für Mitarbeitende | gebaut, mit Tests für Token-Prüfung und Werkzeuge | App-Registrierung, Abnahme mit Claude ([02 §7](02-BETRIEB.md)) |
| Infrastruktur (`infra/main.bicep`, `infra/cd-identity.bicep`) | geschrieben, kompiliert und gelintet; nichts angelegt | Einrichtung nach [02 §2](02-BETRIEB.md), jeder Schritt nach einzelnem Ja |
| CI/CD | CI aktiv; CD übersprungen, bis die Variablen aus [02 §4](02-BETRIEB.md) gesetzt sind | Einrichtung |

## Landkarte

| Dokument | Zweck |
|---|---|
| [01-ARCHITEKTUR](01-ARCHITEKTUR.md) | Aufbau, Abläufe, Daten |
| [02-BETRIEB](02-BETRIEB.md) | Einrichtung, Einstellungen, Auslieferung, Abnahme |
| [03-ENTSCHEIDUNGEN](03-ENTSCHEIDUNGEN.md) | Einzige Liste der Entscheidungen und offenen Punkte |
| [04-SICHERHEIT](04-SICHERHEIT.md) | Rechte, Trennung der Origins, Datenschutz |
