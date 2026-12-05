# Betrieb

> **Status:** Gültig · Stand 05.12.2026 · Einrichtung, Einstellungen, Auslieferung und Abnahme. Schritte 1–11 ausgeführt (§2a); Abnahme, Connector in Claude und Branding offen.

## 1. Grundsatz

Jeder Schritt in §2, der etwas anlegt oder Rechte, Identitäten oder Secrets ändert, braucht Johannes' einzelnes Ja ([AGENTS.md](../AGENTS.md)). What-if und `show`/`list` sind frei.

## 2. Einrichtung in dieser Reihenfolge

| # | Schritt | Befehl / Ort | Ja nötig |
|---|---|---|---|
| 1 | Ressourcengruppe anlegen | `az group create --name SQUER_SHARE --location westeurope --tags product=squer-share` | ja |
| 2 | Infrastruktur prüfen und anlegen | `infra/deploy.sh whatif`, dann `infra/deploy.sh apply`. Die Client-IDs dürfen beim ersten Lauf leer sein | ja |
| 3 | External-ID-Mandant `squershare` anlegen ([S-11](03-ENTSCHEIDUNGEN.md)) | einmalig `az provider register --namespace Microsoft.AzureActiveDirectory`; dann `infra/deploy.sh whatif-extid` und `apply-extid` (`infra/external-id.bicep`). Danach im neuen Mandanten das Branding setzen (SQUER-Logo im Anmeldedialog) | ja |
| 4 | App-Registrierung **im External-ID-Mandanten** | Web-Redirect `https://<portal>/.auth/login/externalid/callback`; Benutzerflow „E-Mail mit Einmalcode“ **ohne** Self-Service-Registrierung (`isSignUpAllowed: false`, [S-2](03-ENTSCHEIDUNGEN.md)); Claim `email` im ID-Token; Client-Secret anlegen | ja |
| 5 | App-Registrierung **im SQUER-Mandanten** | Web-Redirect `https://<portal>/.auth/login/aad/callback`; SPA-Redirect `https://<portal>/mail-redirect.html`; delegiert `User.Read` und `Mail.Send`; App-Rolle `Share.Admin`; im Unternehmensanwendungs-Eintrag **„Zuweisung erforderlich“ aus**, damit alle Mitarbeitenden sich anmelden können ([S-25](03-ENTSCHEIDUNGEN.md)); die Rolle `Share.Admin` nur den Admins zuweisen (Person oder Gruppe); Client-Secret anlegen | ja |
| 5a | App-Registrierung **„SQUER Share MCP“ im SQUER-Mandanten** (nur für den Connector, [S-21](03-ENTSCHEIDUNGEN.md)) | Web-Redirect `https://claude.ai/api/mcp/auth_callback`; „Expose an API“ mit App-ID-URI `api://<client-id>` und delegiertem Scope `Share.Manage` (nur Admins einwilligen lassen); App-Rolle `Share.Admin`; `accessTokenAcceptedVersion: 2` im Manifest; **„Zuweisung erforderlich“ aus** (alle Mitarbeitenden nutzen den Connector) und `Share.Admin` denselben Admins wie in 5 zuweisen; Client-Secret für Claude anlegen. Die Client-ID kommt als `mcpAppId` in `infra/main.bicepparam` | ja Zusätzlich die Adresse des Connectors `https://<portal>/api/mcp` als zweite App-ID-URI eintragen: Claude nennt sie bei der Anmeldung als Ressource, und Entra verlangt, dass Ressource und Scope dieselbe Anwendung bezeichnen (sonst AADSTS9010010); als URI erlaubt Entra nur verifizierte Domains, deshalb die Portal-Adresse und nicht der Hostname der Function App. |
| 5b | App-Registrierung **„SQUER Share Gastkonten“ im SQUER-Mandanten** (Konten der Externen, [S-2](03-ENTSCHEIDUNGEN.md)) | mehrinstanzenfähig, ohne Redirect und ohne Secret; Anwendungsrecht Microsoft Graph `User.ReadWrite.All`; föderierte Anmeldung: Aussteller `https://login.microsoftonline.com/<SQUER-Mandant>/v2.0`, Subject = Objekt-ID der Identität `id-share`, Zielgruppe `api://AzureADTokenExchange`. Im External-ID-Mandanten: Dienstprinzipal anlegen und `User.ReadWrite.All` zuweisen (Admin-Einwilligung). Die Client-ID kommt als `guestDirectoryAppId` in `infra/main.bicepparam` | ja |
| 6 | Secrets in den Key Vault | `az keyvault secret set --vault-name <kv> --name aad-client-secret --file <datei>`; ebenso `externalid-client-secret`. Nie in die Shell-History oder den Chat | ja |
| 7 | Client-IDs eintragen | `internalAuthAppId`, `externalIdAppId` in `infra/main.bicepparam`, per PR; dann `infra/deploy.sh apply` | ja |
| 8 | Identität der CD | `infra/deploy.sh whatif-cd`, dann `apply-cd`; Ausgabe `clientId` als Variable `AZURE_CLIENT_ID` | ja |
| 9 | GitHub: Environment `production` und Variablen aus §4 | Repository-Einstellungen | ja |
| 10 | Domain `share.squer.io` ([S-10](03-ENTSCHEIDUNGEN.md)) | §8 | ja |
| 11 | Erste Auslieferung | Merge nach `main` → CI → CD | Merge-Ja |
| 12 | Abnahme | §6 | – |
| 13 | Skill und Connector in Claude bereitstellen | §7 | ja |

## 2a. Stand der Einrichtung

Ausgeführt am 04.12.2026. Alle Werte sind Konfiguration, keine Secrets.

| Was | Wert |
|---|---|
| Ressourcengruppe | `SQUER_SHARE` (westeurope) |
| Static Web App | `swa-share`, Standard-Hostname `lively-bush-08adf1903.6.azurestaticapps.net` |
| Function App (Content-Host, Connector) | `func-share-5jjzkra7`, `https://func-share-5jjzkra7.azurewebsites.net` |
| Key Vault | `kv-share-5jjzkra7tst3c`; Secrets `aad-client-secret`, `externalid-client-secret`, gültig bis 04.12.2027 |
| Speicherkonto | `stshare5jjzkra7tst3c` |
| External-ID-Mandant | `squershare.onmicrosoft.com`, ID `41b6d819-cc76-4455-8636-b48c1289f59a`; Benutzerflow „SQUER Share – E-Mail mit Einmalcode“ ohne Selbstregistrierung |
| App „SQUER Share“ (External ID) | Client-ID `1e48aba7-2231-4f0f-9968-05bdabf876c7` |
| App „SQUER Share“ (SQUER-Mandant) | Client-ID `3786ac25-6395-4a12-9917-640e803a656f`; `Share.Admin`: Johannes |
| App „SQUER Share MCP“ (SQUER-Mandant) | Client-ID `cd824dbc-00bc-42e3-a26b-e7f7c5ad289d`, App-ID-URI `api://cd824dbc-00bc-42e3-a26b-e7f7c5ad289d`; `Share.Admin`: Johannes |
| App „SQUER Share Gastkonten“ (SQUER-Mandant, mehrinstanzenfähig) | Client-ID `4efd2566-9dbb-47bd-bf5f-719f6baf776d`; föderierte Anmeldung von `id-share`; `User.ReadWrite.All` nur im Mandanten `squershare` |
| Domain | `https://share.squer.io` (CNAME bei GoDaddy, Zertifikat DigiCert bis 04.06.2027); Redirect-URIs für Domain und Standard-Hostname |
| Identität der CD | `id-share-cd`, Client-ID `484d7db9-aebc-4fd9-9677-4d889c2ba867`; Subject `repo:squer-solutions@52717572/SQUER-share@1483825080:environment:production` (die Organisation nutzt ein OIDC-Subject mit festen IDs) |
| GitHub | Environment `production` (nur `main`), Variablen aus §4 gesetzt |

Johannes hat zusätzlich die Rolle Key Vault Secrets Officer auf dem Key Vault, um die Secrets zu erneuern. Offen: Branding des Anmeldedialogs (S-11; per Azure CLI nicht möglich, im Entra Admin Center setzen), Abnahme (§6), Connector in Claude (§7).

## 3. Einstellungen der Function App

Alle Einstellungen setzt `infra/main.bicep`. Keine davon ist ein Secret.

| Name | Bedeutung |
|---|---|
| `STORAGE_ACCOUNT_NAME` | Speicherkonto für Tabellen und Dateien, Zugriff mit der Identität `id-share` |
| `INTERNAL_TENANT_ID` | SQUER-Mandant; nur dessen Konten werden `employee` oder `share_admin` |
| `ADMIN_APP_ROLE` | App-Rolle, die zum Admin macht, Standard `Share.Admin` |
| `PORTAL_ORIGIN` | Origin des Portals; nur dieser darf Inhalte einbetten (`frame-ancestors`) |
| `CONTENT_BASE_URL` | Hostname der Function App, unter dem der Content-Host und der Connector erreichbar sind |
| `MCP_CLIENT_ID` | Client-ID der App-Registrierung „SQUER Share MCP“ (Zielgruppe der Tokens); leer schaltet `/api/mcp` ab |
| `EXTERNAL_TENANT_ID`, `EXTERNAL_TENANT_DOMAIN` | External-ID-Mandant, in dem die Konten der Externen angelegt werden |
| `GUEST_DIRECTORY_CLIENT_ID` | Client-ID der App-Registrierung „SQUER Share Gastkonten“; leer heißt: kein Konto kann angelegt werden, also wird nichts freigegeben |
| `MCP_SCOPE` | optional, Standard `Share.Manage` |
| `MCP_ALLOWED_ORIGINS` | optional, Standard `https://claude.ai,https://claude.com`; Browser-Origins, die den Connector aufrufen dürfen |
| `INTERNAL_DOMAINS` | optional, in `infra/main.bicep` nicht gesetzt, Standard `squer.io`; kommagetrennte Mail-Domains der SQUER-Konten, exakt, ohne Subdomains. Nur Adressen dieser Domains lassen sich intern hinzufügen (Mitglied eines Artefakts oder Workspace, Besitz), und nur andere Adressen extern einladen ([S-84](03-ENTSCHEIDUNGEN.md), [S-85](03-ENTSCHEIDUNGEN.md)); die Oberfläche liest die Liste über `GET /api/manage/settings`. Haben Konten des SQUER-Mandanten weitere Mail-Domains, gehören diese hierher. Gibt kein Recht |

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

## 4a. Umstellung auf Rollen für alle Mitarbeitenden

Vor oder mit der Auslieferung von [S-25](03-ENTSCHEIDUNGEN.md) (je Schritt Johannes' Ja):

1. Unternehmensanwendungen „SQUER Share“ und „SQUER Share MCP“ im SQUER-Mandanten: „Zuweisung erforderlich“ ausschalten. Sonst kommen nur zugewiesene Personen hinein.
2. `Share.Admin` bleibt nur bei den Admins (derzeit Johannes) in beiden Anwendungen.
3. Für den Scope `Share.Manage` die Einwilligung für alle erteilen (Admin-Einwilligung für den Mandanten), sonst fragt Entra jede Person einzeln oder verweigert, wenn Benutzereinwilligung gesperrt ist.
4. Keine Änderung an Infrastruktur oder Einstellungen: Die Timer-Function `purgeTrash` läuft im bestehenden Plan; `id-share` hat bereits Storage Blob Data Owner (nötig, um Blob-Versionen zu löschen) und Storage Table Data Contributor.
5. Bestehende Artefakte haben noch kein Feld `ownerEmail`; die API liest dann `createdBy` als Besitzer*in. Beim nächsten Speichern wird das Feld geschrieben.

## 5. Überwachung

Application Insights `appi-share` (Fehler der Functions), Budget `budget-share` mit Warnung bei 80 % und bei prognostizierten 100 %.

## 6. Abnahme nach der Einrichtung

1. Ein SQUER-Konto ohne App-Rolle kommt nach dem SQUER-Login in `/admin`, Kopfzeile „Mitarbeiter*in“, und sieht nur eigene und mit ihm geteilte Artefakte. Ein Konto mit `Share.Admin` sieht „Admin“ und alle Artefakte (Ort „Alle“ in der Seitenleiste). Eine externe Anmeldung erreicht `/admin` und `/api/manage/*` nicht.
1a. Intern teilen: Admin oder Besitzer*in teilt ein Artefakt mit „Lesen“ an eine Kollegin; sie sieht es unter „Mit mir geteilt“, ohne Knöpfe zum Bearbeiten, Löschen und Teilen. Mit „Lesen + Teilen“ erscheinen die Knöpfe zum Teilen und Einladen, mit „Bearbeiten“ alle.
1c. Benutzer: „Benutzer“ zeigt als Admin alle Personen, Externe und Interne; die Umschalter „Alle / Extern / Intern“, die Suche und der Statusfilter grenzen ein, `/admin/externe` führt auf `/admin/benutzer/extern`. Als Mitarbeiter*in erscheinen nur Personen an eigenen und geteilten Artefakten, aufgeklappt nur diese Artefakte; bei Artefakten ohne Recht „teilen“ steht „nur <Besitzer*in> / Admin“ statt der Knöpfe. „+“ lädt eine externe Testadresse zu zwei Artefakten ein (eine Mail) und fügt im Reiter „Intern“ eine Kollegin mit „Lesen“ hinzu. Eine Freigabe mit Ablauf in fünf Tagen zeigt „läuft ab am …“; „Verlängern um 30 Tage“ verschiebt das Ende. „Alle Freigaben widerrufen“ nennt die Anzahl und lässt Freigaben fremder Artefakte bestehen. Am Handy erscheinen Karten statt der Tabelle.
1b. Papierkorb: Artefakt löschen; ein eingeladener Externer sieht es sofort nicht mehr. In „Papierkorb“ steht das Datum der endgültigen Löschung; „Wiederherstellen“ macht es wieder sichtbar. Nach 30 Tagen zeigt das Log der Function App `trash purged` mit der ID.
1g. Eingaben ([S-84](03-ENTSCHEIDUNGEN.md) bis [S-89](03-ENTSCHEIDUNGEN.md)): (a) Im Teilen-Dialog unter „Intern“ eine fremde Adresse (z. B. `name@gmail.com`) eintragen: Es erscheint „Diese Adresse gehört nicht zu SQUER …“, kein Mitglied entsteht; „Als Externe einladen“ wechselt zu „Extern“ mit der Adresse. Dasselbe in „Workspace teilen“ und unter „Benutzer → Person einladen → Intern“. (b) Unter „Extern“ eine Adresse `@squer.io` eintragen: „Das ist eine SQUER-Adresse …“, es entsteht keine Freigabe und im External-ID-Mandanten kein Konto (dort unter „Benutzer“ nachsehen). (c) Die Seite „Benutzer“ zeigt bei internen Einträgen von früher ohne SQUER-Adresse „keine SQUER-Adresse – hat keinen Zugriff“; „Aus allen Artefakten entfernen“ bzw. „Entfernen“ im Teilen-Dialog entfernt sie. (d) Einen Ordner mit dem Namen eines Ordners derselben Ebene in anderer Schreibweise anlegen (z. B. „ workshops “ neben „Workshops“): „Diesen Namen gibt es hier schon“; ebenso ein zweiter Workspace gleichen Namens. (e) Eine abgelaufene Freigabe im Teilen-Dialog erneut einladen: In „Eingeladene Personen“ steht weiter eine Zeile für die Adresse, jetzt aktiv. (f) Auf einem Konto des SQUER-Mandanten mit anderer Mail-Domain prüfen, ob es als Mitglied gebraucht wird; wenn ja, die Domain in `INTERNAL_DOMAINS` eintragen.
1e. Verlauf ([S-70](03-ENTSCHEIDUNGEN.md)): An einem Artefakt eine Fassung ersetzen, intern teilen, eine Freigabe ändern und widerrufen; „Aufrufe & Verlauf“ zeigt unter den Aufrufen je Änderung eine Zeile mit Person und Zeit, die neueste zuerst. Dasselbe über den Connector (`update_artifact`), danach `list_activity`. Eine Kollegin mit „Lesen“ sieht den Verlauf, ein Konto ohne Recht bekommt „nicht gefunden“. Im Dialog „Workspace teilen“ zeigt „Verlauf des Workspace“ Mitglieder- und Ordneränderungen.
1d. Workspaces ([S-40](03-ENTSCHEIDUNGEN.md) bis [S-44](03-ENTSCHEIDUNGEN.md)): Als Mitarbeiter*in einen Workspace anlegen, einen Ordner und einen Unterordner anlegen, ein Artefakt über „＋“ im Ordner hochladen; der Dialog zeigt danach den Prüfbericht der Fassung ([S-32](03-ENTSCHEIDUNGEN.md)), die Liste das Zeichen dazu. Unter „Benutzer“ stehen die Mitglieder des Workspace mit „über Workspace <Name>“ und „im Workspace verwalten“; die Kollegin mit „Lesen“ sieht dort die Personen des Workspace, aber keine Knöpfe zum Ändern. Eine Kollegin mit „Lesen“ hinzufügen: Sie sieht den Workspace in der Seitenleiste, öffnet die Vorschau, hat aber kein „＋“ und im Menü „⋯“ weder Bearbeiten noch Teilen; unter „Mit mir geteilt“ erscheint das Artefakt nicht. Mit „Lesen + Teilen“ kommt „Teilen“ dazu, mit „Bearbeiten“ alles. Eine Person ohne Mitgliedschaft erhält für `/admin/w/<id>` und für das Artefakt „nicht gefunden“. Ein Artefakt aus „Meine Ablage“ in den Workspace verschieben und wieder heraus; eine bestehende externe Freigabe bleibt gültig. Ein Ordner mit Inhalt und ein Workspace mit Artefakten lassen sich nicht löschen; das letzte Mitglied mit „Bearbeiten“ lässt sich nicht entfernen oder herabstufen. Ein eingeladener Externer sieht nach wie vor nur einzeln freigegebene Artefakte. „Deaktivieren“ nimmt ein Artefakt für Externe offline (Status „Deaktiviert“); das Wort „Archiv“ kommt nirgends vor.

1f. Person löschen ([S-82](03-ENTSCHEIDUNGEN.md)): Als Admin auf „Benutzer“ im Menü „⋯“ einer externen Testadresse „Person löschen …“ wählen; die Rückfrage nennt Adresse und Anzahl der Freigaben. Danach fehlt die Adresse in der Liste, ihre Anmeldung führt zu nichts mehr, im External-ID-Mandanten steht das Konto unter „Gelöschte Benutzer“, und „Aufrufe & Verlauf“ der Artefakte zeigt weiter die Aufrufe und den Eintrag „Person gelöscht“. Ein Konto ohne `Share.Admin` sieht den Menüpunkt nicht. Meldet die Oberfläche, das Konto sei nicht gelöscht worden: „Konto erneut löschen“ wählen; hilft das nicht, das Konto im External-ID-Mandanten von Hand löschen (die Freigaben sind dann schon entfernt).
2. In Claude mit dem Skill ein Artefakt in vier Fassungen exportieren und mit „Export aus Claude hochladen“ auf einmal hochladen. Die Vorschau jeder Fassung öffnet den Betrachter im Portal (Leiste, darunter das Artefakt im Rahmen), im Design aus Claude; die Adresszeile bleibt beim Portal; CDN-Skripte laden, `fetch` nach außen ist blockiert. Die Handy-Fassung erscheint am Desktop im Rahmen.
3. Eine private Testadresse einladen (30 Tage). Die Mail kommt aus dem eigenen Postfach und liegt in den Gesendeten Elementen.
4. Mit der Testadresse anmelden, am Desktop und am Handy. Nur dieses Artefakt ist sichtbar; „Auf Deutsch öffnen“ und „Open in English“ öffnen den Betrachter mit der Fassung für das Gerät; die Sprache lässt sich in der Leiste wechseln, „Vollbild“ funktioniert. Abgemeldet den Link `https://<portal>/a/<id>` öffnen: Nach der Anmeldung (extern und intern) erscheint genau dieses Artefakt; mit einem Konto ohne Recht die Seite „Kein Zugriff“. PDF und Bild erscheinen ebenfalls im Rahmen (am iPhone prüfen: Safari zeigt PDFs im Rahmen eingeschränkt). Die Aufrufe erscheinen mit Fassung in der Verwaltung und in der Übersicht „Externe“. Ein Neuladen holt ein neues Ticket und zeigt das Artefakt wieder. Die Adresse des Inhalts (`…/api/content/<ticket>`, aus den Entwicklerwerkzeugen) in einem neuen Tab zeigt den Hinweis „über das Portal öffnen“ statt des Inhalts; ein Abruf derselben Adresse mehr als 20 Sekunden nach dem Öffnen (z. B. mit `curl`) antwortet 404 ([S-31](03-ENTSCHEIDUNGEN.md)). PDFs am Desktop und am Handy prüfen: Sie müssen vollständig laden.
4a. Anmeldeseite ([S-60](03-ENTSCHEIDUNGEN.md)): Abgemeldet „Mit E-Mail-Code anmelden“ wählen: Es erscheint die Anmeldung von External ID; nach Eingabe der Testadresse kommt ein Einmalcode per Mail, **kein** Passwortfeld. „Direkt mit SQUER-Konto anmelden“ führt zur SQUER-Anmeldung. Von einem Link `/a/<id>` aus führt jede der Anmeldungen zurück auf diesen Link.
4b. Liste der Externen ([S-62](03-ENTSCHEIDUNGEN.md)), am Desktop und am Handy: Das eingeladene Artefakt trägt „Neu“ und „freigegeben von <Adresse der einladenden Person>“ und „verfügbar bis …“. Nach dem Öffnen ist „Neu“ weg; nach dem Ersetzen einer Fassung steht „Aktualisiert am …“ und die Karte rückt nach vorn. Eine Freigabe mit höchstens 7 Tagen zeigt „läuft bald ab“. Kopfzeile am Handy: Adresse und „Abmelden“ sind sichtbar.
5. Eine andere Adresse meldet sich an und sieht die Seite „Derzeit nichts freigegeben“ mit ihrer Adresse und „Andere Adresse verwenden“. Ein direkter Aufruf von `/a/<id>` zeigt „Kein Zugriff“ ([S-61](03-ENTSCHEIDUNGEN.md)) mit der angemeldeten Adresse: „Zugriff anfragen“ öffnet im Mailprogramm eine Mail ohne Empfänger mit dem Link; „Mit anderer Adresse anmelden“ meldet ab und führt nach der neuen Anmeldung zurück auf denselben Link. Dasselbe mit einem SQUER-Konto ohne Recht prüfen.
6. Freigabe widerrufen. Das geöffnete Artefakt lädt nach einem Neuladen nicht mehr.
7. `scripts/check-direct-access.sh <function-host>` meldet keinen Fehler (auch: `/api/mcp` ohne Token antwortet 401).
9. Connector: In Claude den Connector hinzufügen (§7), mit einem SQUER-Konto anmelden, `list_workspaces` und `list_artifacts` aufrufen, ein Artefakt anlegen (auch mit `workspaceId` in einem Workspace), eine Fassung hochladen, `preview_link` öffnen. Ein Konto ohne `Share.Admin` sieht nur Eigenes und mit ihm Geteiltes; mit der Rolle alles.
9c. Connector, Externe einladen ([S-83](03-ENTSCHEIDUNGEN.md)): In Claude mit verbundenem Mail-Connector (Microsoft 365) „lade <private Testadresse> zu <Artefakt> ein“. Claude zeigt zuerst Empfänger*in, Ablauf, den ganzen Mailtext und den Vorschau-Link und fragt nach; bis zum Ja gibt es im Portal keine Freigabe. Nach dem Ja steht die Freigabe im Portal, die Mail kommt mit genau diesem Text an und liegt in den eigenen Gesendeten Elementen, danach zeigt „Aufrufe & Verlauf“ die Einladung. Dasselbe ohne Mail-Connector: Claude weist vorher darauf hin und bietet an, nur die Freigabe anzulegen oder im Portal einzuladen; die Freigabe steht dann als „Mail nicht gesendet“. Eine SQUER-Adresse und ein deaktiviertes Artefakt werden abgelehnt. In Azure bleibt alles unverändert: kein neues Recht, keine neue Einstellung.
9a. Connector, Workspaces ([S-77](03-ENTSCHEIDUNGEN.md), [S-84](03-ENTSCHEIDUNGEN.md)): In Claude einen Workspace anlegen, umbenennen, einen Ordner anlegen und umbenennen, eine Kollegin mit „Lesen“ hinzufügen, ihre Stufe ändern, ein Artefakt in den Ordner und zurück in die eigene Ablage verschieben, den leeren Ordner löschen, die Kollegin entfernen. Claude fragt vor dem Verschieben, dem Löschen des Ordners und dem Entfernen nach. Eine externe Adresse als Mitglied wird abgelehnt; ein Konto, das nicht Mitglied ist, bekommt „nicht gefunden“, ein Mitglied mit „Lesen“ „forbidden“. Es geht keine Mail hinaus.
9b. Standard-Ablauf ([S-76](03-ENTSCHEIDUNGEN.md)): Im Dialog „Workspace teilen“ den Standard-Ablauf auf 7 Tage stellen. Der Teilen-Dialog eines Artefakts in diesem Workspace startet unter „Extern“ mit 7 Tagen und nennt die Vorgabe; eine andere Dauer lässt sich wählen. Eine zuvor angelegte Freigabe behält ihren Ablauf. Ein Mitglied mit „Lesen“ sieht die Einstellung, kann sie aber nicht ändern.
8. PDF und Bild lassen sich ansehen.

## 7. Claude: Skill und Connector

Beides richtet eine Person mit Owner-Rechten in der Claude-Organisation ein; jeder Schritt nach einzelnem Ja von Johannes.

**Skill.** `scripts/build-skill.sh` erzeugt `dist-skill/squer-share-export.zip`; die CI legt dieselbe Datei als Artefakt „squer-share-export“ ab. Die ZIP-Datei wird in Claude als Organisations-Skill hochgeladen. Eine neue Fassung des Skills entsteht nur über einen PR in diesem Repository.

**Connector.** In Claude einen eigenen Connector anlegen: URL `https://<portal>/api/mcp` (z. B. `https://share.squer.io/api/mcp`; die Static Web App reicht den Aufruf an die Function App weiter), OAuth-Client-ID und -Secret der App-Registrierung „SQUER Share MCP“ (§2, Schritt 5a). Das Secret wird nur dort eingetragen, nie in Repository, Chat oder Log. Mitarbeitende verbinden sich danach einzeln mit ihrem SQUER-Konto. Wer über Claude Externe einladen will ([S-83](03-ENTSCHEIDUNGEN.md)), verbindet in Claude zusätzlich den eigenen Mail-Connector (Microsoft 365); SQUER Share braucht dafür keine Einstellung und kein Recht.

Noch nicht in Azure geprüft: ob Claude die Anmeldung über Entra ID mit dem Hinweis aus `/api/mcp/oauth-protected-resource` ohne weitere Anpassung durchläuft (Entra kennt keine dynamische Client-Registrierung und erwartet den Scope `api://<client-id>/Share.Manage`). Scheitert das, ist der nächste Schritt eine eigene Domain für den Endpunkt mit passender App-ID-URI ([S-24](03-ENTSCHEIDUNGEN.md)).

## 8. Domain `share.squer.io`

Der CNAME-Eintrag besteht bereits. Er muss auf den Standard-Hostnamen der Static Web App zeigen, den Azure erst beim Anlegen vergibt (Schritt 2). Reihenfolge:

1. Nach `infra/deploy.sh apply` den Hostnamen lesen: `az staticwebapp show --name <swa> --resource-group SQUER_SHARE --query defaultHostname -o tsv`, z. B. `zealous-river-0a1b2c3d4.4.azurestaticapps.net`.
2. Im DNS von `squer.io`: `share` CNAME → dieser Hostname (ohne `https://`, ohne Pfad), TTL 3600 oder kürzer. Kein A-, AAAA- oder TXT-Eintrag für `share` daneben; ein CNAME verträgt keine weiteren Einträge mit demselben Namen.
3. Gibt es für `squer.io` CAA-Einträge, muss einer DigiCert erlauben (`0 issue "digicert.com"`); sonst stellt Azure kein Zertifikat aus. Ohne CAA-Einträge ist nichts zu tun.
4. Warten, bis der CNAME weltweit sichtbar ist (`nslookup share.squer.io` zeigt den Hostnamen der Static Web App).
5. `customDomain = 'share.squer.io'` in `infra/main.bicepparam` per PR, dann `infra/deploy.sh whatif` und `apply`. Azure prüft den CNAME und stellt das Zertifikat aus (bis zu einige Stunden). Erst dann setzen, sonst scheitert die Bereitstellung an der Validierung.
6. Redirect-URIs auf `https://share.squer.io/...` umstellen: App-Registrierung im External-ID-Mandanten (`/.auth/login/externalid/callback`), im SQUER-Mandanten (`/.auth/login/aad/callback` und SPA `/mail-redirect.html`).
7. Prüfen: `https://share.squer.io` lädt mit gültigem Zertifikat; der Standard-Hostname leitet nicht um, bleibt aber erreichbar. Einladungen enthalten ab dann Links auf `share.squer.io`.
