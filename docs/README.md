# Dokumentation

> **Status:** Gültig · Stand 04.12.2026 · Einstieg und Landkarte. Jede Datei unter `docs/` ist hier genannt.

SQUER Share ist ein eigener, vom SQUER Board getrennter Bereich in Azure für Artefakte, die SQUER Kunden und anderen Externen bereitstellt ([S-1](03-ENTSCHEIDUNGEN.md)).

## Stand auf einen Blick

| Baustein | Stand im Code | Nächster Schritt |
|---|---|---|
| API (Freigaben, Ablauf, Widerruf, Aufrufe, Einladungsprotokoll, Content-Host) | gebaut, mit Tests gegen einen Speicher im Arbeitsspeicher | Abnahme nach Einrichtung |
| Oberfläche (Login, Liste, Ansicht, Verwaltung, Einladung aus dem eigenen Postfach) | gebaut | Abnahme nach Einrichtung |
| Infrastruktur (`infra/main.bicep`, `infra/cd-identity.bicep`) | geschrieben, kompiliert und gelintet; nichts angelegt | Einrichtung nach [02 §2](02-BETRIEB.md), jeder Schritt nach einzelnem Ja |
| CI/CD | CI aktiv; CD übersprungen, bis die Variablen aus [02 §4](02-BETRIEB.md) gesetzt sind | Einrichtung |

## Landkarte

| Dokument | Zweck |
|---|---|
| [01-ARCHITEKTUR](01-ARCHITEKTUR.md) | Aufbau, Abläufe, Daten |
| [02-BETRIEB](02-BETRIEB.md) | Einrichtung, Einstellungen, Auslieferung, Abnahme |
| [03-ENTSCHEIDUNGEN](03-ENTSCHEIDUNGEN.md) | Einzige Liste der Entscheidungen und offenen Punkte |
| [04-SICHERHEIT](04-SICHERHEIT.md) | Rechte, Trennung der Origins, Datenschutz |
