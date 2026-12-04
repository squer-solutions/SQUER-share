# Betrieb

> **Status:** Gültig · Stand 04.12.2026 · Einrichtung, Einstellungen, Auslieferung und Abnahme. Nichts davon ist ausgeführt.

## 1. Grundsatz

Jeder Schritt in §2, der etwas anlegt oder Rechte, Identitäten oder Secrets ändert, braucht Johannes' einzelnes Ja ([AGENTS.md](../AGENTS.md)). What-if und `show`/`list` sind frei.

## 2. Einrichtung in dieser Reihenfolge

| # | Schritt | Befehl / Ort | Ja nötig |
|---|---|---|---|
| 1 | Ressourcengruppe anlegen | `az group create --name SQUER_SHARE --location westeurope --tags product=squer-share` | ja |
| 2 | Infrastruktur prüfen und anlegen | `infra/deploy.sh whatif`, dann `infra/deploy.sh apply`. Die Client-IDs dürfen beim ersten Lauf leer sein | ja |
| 3 | External-ID-Mandant anlegen (z. B. `squershare`) | als Bicep-Ressource `Microsoft.AzureActiveDirectory/ciamDirectories` oder im Entra Admin Center; offen: [S-11](03-ENTSCHEIDUNGEN.md) | ja |
| 4 | App-Registrierung **im External-ID-Mandanten** | Web-Redirect `https://<portal>/.auth/login/externalid/callback`; Benutzerflow „E-Mail mit Einmalcode“ mit Self-Service-Registrierung; Claim `email` im ID-Token; Client-Secret anlegen | ja |
| 5 | App-Registrierung **im SQUER-Mandanten** | Web-Redirect `https://<portal>/.auth/login/aad/callback`; SPA-Redirect `https://<portal>/mail-redirect.html`; delegiert `User.Read` und `Mail.Send`; App-Rolle `Share.Admin`; im Unternehmensanwendungs-Eintrag „Zuweisung erforderlich“ an und die Rolle den berechtigten Personen oder einer Gruppe zuweisen; Client-Secret anlegen | ja |
| 6 | Secrets in den Key Vault | `az keyvault secret set --vault-name <kv> --name aad-client-secret --file <datei>`; ebenso `externalid-client-secret`. Nie in die Shell-History oder den Chat | ja |
| 7 | Client-IDs eintragen | `internalAuthAppId`, `externalIdAppId` in `infra/main.bicepparam`, per PR; dann `infra/deploy.sh apply` | ja |
| 8 | Identität der CD | `infra/deploy.sh whatif-cd`, dann `apply-cd`; Ausgabe `clientId` als Variable `AZURE_CLIENT_ID` | ja |
| 9 | GitHub: Environment `production` und Variablen aus §4 | Repository-Einstellungen | ja |
| 10 | Domain | CNAME `share.squer.io` → Standard-Hostname der Static Web App; `customDomain` setzen und `apply`; Redirect-URIs aus 4 und 5 ergänzen | ja |
| 11 | Erste Auslieferung | Merge nach `main` → CI → CD | Merge-Ja |
| 12 | Abnahme | §6 | – |

## 3. Einstellungen der Function App

Alle Einstellungen setzt `infra/main.bicep`. Keine davon ist ein Secret.

| Name | Bedeutung |
|---|---|
| `STORAGE_ACCOUNT_NAME` | Speicherkonto für Tabellen und Dateien, Zugriff mit der Identität `id-share` |
| `INTERNAL_TENANT_ID` | SQUER-Mandant; nur dessen Konten können `share_admin` werden |
| `ADMIN_APP_ROLE` | App-Rolle für die Verwaltung, Standard `Share.Admin` |
| `PORTAL_ORIGIN` | Origin des Portals; nur dieser darf Inhalte einbetten (`frame-ancestors`) |
| `CONTENT_BASE_URL` | Hostname der Function App, unter dem der Content-Host ausliefert |

Die Static Web App erhält `AAD_CLIENT_ID`, `AAD_CLIENT_SECRET`, `EXTERNALID_CLIENT_ID` und `EXTERNALID_CLIENT_SECRET`. Die beiden Secrets sind Key-Vault-Verweise.

## 4. Auslieferung (CD)

`.github/workflows/deploy.yml` läuft nach grünem CI auf `main` im Environment `production`. Der Workflow meldet sich per OIDC mit `id-share-cd` an, liefert API und Oberfläche aus und prüft danach mit `scripts/check-direct-access.sh` die Grenze der Function App. Er ändert keine Infrastruktur, Einstellungen oder Rechte. Bis `AZURE_CLIENT_ID` gesetzt ist, wird er übersprungen.

| Repository-Variable | Wert |
|---|---|
| `AZURE_CLIENT_ID` | Client-ID von `id-share-cd` |
| `AZURE_TENANT_ID` | `db875e60-f00f-4cf6-a89a-482b619b6d41` |
| `AZURE_SUBSCRIPTION_ID` | `70f47921-e885-489b-9253-a95ea072228d` |
| `AZURE_RESOURCE_GROUP` | `SQUER_SHARE` |
| `AZURE_FUNCTION_APP` / `AZURE_STATIC_WEB_APP` | Ausgaben von `infra/deploy.sh apply` |
| `CONTENT_ORIGIN` | Ausgabe `contentOrigin` |
| `EXTERNALID_WELL_KNOWN` | `https://<mandant>.ciamlogin.com/<mandant-id>/v2.0/.well-known/openid-configuration` |
| `MAIL_CLIENT_ID` | Client-ID der App-Registrierung aus §2 Schritt 5 |

**Rollback:** den Merge-Commit per PR zurücknehmen; die CD liefert den vorigen Stand aus. Daten bleiben unberührt.

## 5. Überwachung

Application Insights `appi-share` (Fehler der Functions), Budget `budget-share` mit Warnung bei 80 % und bei prognostizierten 100 %.

## 6. Abnahme nach der Einrichtung

1. Ein Konto ohne App-Rolle landet nach dem SQUER-Login auf „kein Zugriff“. Ein Konto mit Rolle sieht `/admin`.
2. HTML-Artefakt in vier Fassungen hochladen (DE/EN × Desktop/Handy), Vorschau jeder Fassung öffnen. Die Seite läuft, CDN-Skripte laden, `fetch` nach außen ist blockiert.
3. Eine private Testadresse einladen (30 Tage). Die Mail kommt aus dem eigenen Postfach und liegt in den Gesendeten Elementen.
4. Mit der Testadresse anmelden, am Desktop und am Handy, Oberfläche auf Deutsch und auf Englisch. Nur dieses Artefakt ist sichtbar, jeweils die passende Fassung; die Aufrufe erscheinen mit Fassung in der Verwaltung und in der Übersicht „Externe“.
5. Eine andere Adresse meldet sich an und sieht nichts. Ein direkter Aufruf von `/a/<id>` zeigt „nicht verfügbar“.
6. Freigabe widerrufen. Das geöffnete Artefakt lädt nach einem Neuladen nicht mehr.
7. `scripts/check-direct-access.sh <function-host>` meldet keinen Fehler.
8. PDF und Bild lassen sich ansehen.
