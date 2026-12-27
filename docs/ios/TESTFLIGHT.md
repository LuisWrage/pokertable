# Die App über TestFlight auf dein iPhone bringen

Für Windows, ohne Mac. Stand 26.12.2026. Der Ablauf ist gebaut und auf einem Linux-Rechner mit nachgestellten Antworten von
Apple durchgespielt. **Mit einem echten Apple-Konto ist er noch nie gelaufen.** Beim ersten Mal kann also etwas haken; dann
steht im roten Schritt auf GitHub, was fehlt. Apple und GitHub benennen Knöpfe manchmal um, deshalb steht zu jedem Schritt die
Anleitung des Herstellers.

Schicke niemandem einen Schlüssel, auch nicht Claude. Kein Schlüssel gehört in den Projektordner.

## Teil 1: Einmal einrichten

### Schritt 0: Erst prüfen, dann bezahlen

Die Mitgliedschaft im Apple Developer Program kostet **99 US-Dollar im Jahr** oder den Preis in deiner Währung
([Apple: Anmeldung](https://developer.apple.com/programs/enroll/)). Kaufe sie erst, wenn das hier stimmt:

- Auf GitHub unter **Actions** sind **Prüfung** und **iOS** für `main` grün.
- Links bei den Abläufen steht **TestFlight**. Das erscheint erst, wenn der Ablauf in `main` angekommen ist.
- Die Serverteile für die App sind online. Das ist eine Bereitstellung und braucht dein Ja.
- Du hast dich für eine endgültige **App-Kennung** entschieden (Bundle-ID), zum Beispiel `de.deinname.pokerclub`. Sie lässt sich
  nach dem ersten Hochladen nie mehr ändern. `app.pokerclub.test` ist nur ein Platzhalter und wird abgelehnt.
- Dein Apple-Konto hat die Zwei-Faktor-Anmeldung und deinen echten Namen. Als Einzelperson steht dieser Name später im App
  Store als Anbieter.

### Schritt 1: Mitglied werden

1. [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll/) öffnen und mit deinem Apple-Konto anmelden.
2. Als **Einzelperson** (Individual) anmelden, Angaben prüfen, bezahlen.
3. Auf die Mail warten, dass die Mitgliedschaft aktiv ist.
4. [developer.apple.com/account](https://developer.apple.com/account) öffnen, zu **Membership details** gehen. Dort steht die
   **Team ID**. Das wird `APPLE_TEAM_ID`.

### Schritt 2: Die App-Kennung registrieren

[Anleitung von Apple](https://developer.apple.com/help/account/identifiers/register-an-app-id/)

1. Auf [developer.apple.com/account](https://developer.apple.com/account) **Certificates, Identifiers & Profiles** öffnen, links
   **Identifiers**, dann **+**.
2. **App IDs**, **Continue**, Typ **App**, **Continue**.
3. Description: `Poker Club`. Bundle ID: **Explicit**, darunter deine App-Kennung.
4. Bei **Capabilities** für den Anfang **nichts** ankreuzen. Push, Apple-Anmeldung und Links kommen in Teil 3.
5. **Continue**, **Register**.

Die App-Kennung wird `IOS_BUNDLE_ID`.

### Schritt 3: Die App in App Store Connect anlegen

[Anleitung von Apple](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/)

1. [appstoreconnect.apple.com](https://appstoreconnect.apple.com/) öffnen. Wartet unter **Business** ein Vertrag, zuerst lesen und
   annehmen.
2. **Apps**, **+**, **New App**.
3. Plattform **iOS**, Name (muss im ganzen App Store frei sein), Sprache **Deutsch**, deine Bundle-ID aus Schritt 2, SKU: eine
   eigene Notiz wie `pokerclub`, **Full Access**. **Create**.
4. In der App links **App Information**. Unter **General Information** steht **Apple ID**, eine reine Zahl. Das wird `IOS_APP_ID`.
   Gemeint ist die Nummer der App, nicht dein Apple-Konto.

Veröffentlicht ist damit nichts.

### Schritt 4: Der Schlüssel für App Store Connect

Damit darf GitHub hochladen. [Anleitung von Apple](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api/)

1. In App Store Connect **Users and Access**, oben **Integrations**, links **App Store Connect API**.
2. Beim ersten Mal **Request Access** und die Bedingungen annehmen.
3. **Team Keys** wählen, nicht Individual Keys. **Generate API Key** oder **+**.
4. Name `GitHub TestFlight`, Zugriff **Admin**. Weniger reicht nicht sicher: Nach
   [Apple](https://developer.apple.com/support/certificates/) dürfen nur Account Holder und Admin ein Verteilungszertifikat anlegen.
5. **Generate**. Die Seite zeigt **Issuer ID** (`APP_STORE_CONNECT_ISSUER_ID`) und **Key ID** (`APP_STORE_CONNECT_KEY_IDENTIFIER`).
6. **Download**. Die Datei `AuthKey_….p8` gibt es nur dieses eine Mal. Ihr Inhalt ist `APP_STORE_CONNECT_PRIVATE_KEY`.

Der Schlüssel gilt für dein ganzes Team bei Apple. Gerät er in falsche Hände, dort sofort **Revoke** drücken.

### Schritt 5: Der Schlüssel für das Zertifikat

Das ist ein **anderer** Schlüssel. Du machst ihn selbst, Apple stellt darauf das Zertifikat aus. In der PowerShell, Zeile für
Zeile:

```powershell
New-Item -ItemType Directory -Force "$HOME\PokerClub-Schluessel"
ssh-keygen -q -t rsa -b 2048 -m PEM -C "PokerClub" -f "$HOME\PokerClub-Schluessel\ios_zertifikat"
```

Bei der Frage nach einer **passphrase** zweimal nur Enter drücken. Der Ablauf kann keinen Schlüssel mit Passwort öffnen, die Datei
schützt der Ort, an dem sie liegt. Es erscheint kein Schlüssel auf dem Bildschirm.

- `ios_zertifikat` ist der geheime Teil. Sein Inhalt ist `CERTIFICATE_PRIVATE_KEY`.
- `ios_zertifikat.pub` wird nicht gebraucht.
- Kennt Windows `ssh-keygen` nicht: Einstellungen, **Optionale Features**, **OpenSSH-Client** hinzufügen.

Lege die `.p8` aus Schritt 4 in denselben Ordner. Sichere den ganzen Ordner verschlüsselt, am einfachsten als Anhang in deinem
Passwort-Manager. Ohne `ios_zertifikat` braucht es ein neues Zertifikat. GitHub zeigt gespeicherte Schlüssel nie wieder an.

### Schritt 6: Den geschützten Ort bei GitHub anlegen

[Anleitung von GitHub](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

1. Im Projekt auf GitHub **Settings**, links **Environments**, **New environment**. Name genau `ios-testflight`, **Configure
   environment**.
2. **Required reviewers** ankreuzen und dich selbst eintragen. **Prevent self-review nicht** ankreuzen, sonst kannst du deinen
   eigenen Start nicht freigeben und eine zweite Person gibt es nicht. **Save protection rules**.
3. Bei **Deployment branches and tags** auf **Selected branches and tags** stellen, **Add deployment branch or tag rule**, `main`,
   **Add rule**.
4. Weiter unten die Werte aus der Tabelle eintragen: **Add environment secret** für jedes Secret, **Add environment variable** für
   jede Variable. Nicht unter "Repository secrets", dort gilt der Schutz nicht.

Einen Schlüssel kopierst du, ohne ihn anzusehen:

```powershell
Get-Content -Raw "$HOME\PokerClub-Schluessel\ios_zertifikat" | Set-Clipboard
```

Bei GitHub ins Feld klicken, Strg+V, **Add secret**. Für die `.p8` genauso, mit ihrem Dateinamen. Danach die Zwischenablage leeren:
Windows-Taste+V, **Alle löschen**. Ist dort die Synchronisierung über Geräte an, vorher ausschalten.

| Name | Art | Woher | Was es ist | Erneuern |
| :--- | :--- | :--- | :--- | :--- |
| `IOS_BUNDLE_ID` | Variable | Schritt 2 | Die endgültige App-Kennung | Nie, sie bleibt für immer |
| `APPLE_TEAM_ID` | Variable | Schritt 1 | Dein Team bei Apple, 10 Zeichen | Nie |
| `IOS_APP_ID` | Variable | Schritt 3 | Die Nummer der App bei Apple, nur Ziffern | Nie |
| `PC_FEATURE_APPLE` | Variable | Teil 3 | Mit Apple anmelden: `YES` oder `NO`. Fehlt sie, gilt `NO` | Beim Einschalten |
| `PC_FEATURE_PUSH` | Variable | Teil 3 | Mitteilungen: `YES` oder `NO`. Fehlt sie, gilt `NO` | Beim Einschalten |
| `PC_FEATURE_LINKS` | Variable | Teil 3 | Einladungslinks öffnen die App: `YES` oder `NO`. Fehlt sie, gilt `NO` | Beim Einschalten |
| `PC_LINK_HOST` | Variable | Nur bei eigener Domain | Name der Seite ohne `https://`. Fehlt sie, gilt die Live-Seite | Beim Umzug auf eine andere Domain |
| `APP_STORE_CONNECT_KEY_IDENTIFIER` | Secret | Schritt 4, "Key ID" | Name des API-Schlüssels | Zusammen mit dem API-Schlüssel |
| `APP_STORE_CONNECT_ISSUER_ID` | Secret | Schritt 4, "Issuer ID" | Wer den Schlüssel ausgestellt hat | Nie |
| `APP_STORE_CONNECT_PRIVATE_KEY` | Secret | Schritt 4, Inhalt der `.p8` | Der API-Schlüssel mit seiner ersten und letzten Zeile | Läuft nicht ab. Neu, wenn er verloren oder bekannt ist |
| `CERTIFICATE_PRIVATE_KEY` | Secret | Schritt 5, Inhalt von `ios_zertifikat` | Der Schlüssel zum Zertifikat mit seiner ersten und letzten Zeile | Bleibt auch für das nächste Zertifikat. Neu, wenn er verloren oder bekannt ist |

Key ID und Issuer ID sind für sich allein nicht geheim. Als Secret erscheinen sie aber nicht in den öffentlichen Protokollen.

### Schritt 7: Zertifikat und Profil anlegen lassen (einmal)

1. **Actions**, links **TestFlight**, rechts **Run workflow**.
2. Bei **Use workflow from** steht `main`. Das Kästchen **Zertifikat und Profil anlegen** ankreuzen. **Run workflow**.
3. Den neuen Eintrag öffnen. Nach dem ersten Teil fragt GitHub: **Review deployments**, `ios-testflight` ankreuzen, **Approve and
   deploy**.

Dieser Lauf prüft zuerst, was es bei Apple schon gibt, und legt nur an, was fehlt: ein Zertifikat für deinen Schlüssel und ein
Profil für die App. Er lädt nichts hoch und widerruft nichts. Grün heißt, die Signatur funktioniert.

### Schritt 8: Der erste Build

1. Noch einmal **Run workflow**, diesmal **ohne** Kästchen, und wieder freigeben.
2. Der Lauf baut, prüft das fertige Paket, lädt es hoch und wartet bis zu 20 Minuten auf Apple. Auf der Seite des Laufs stehen
   **Upload** und **Verarbeitung** getrennt.
3. "Bei Apple noch nicht fertig" ist kein Fehler. Apple schickt eine Mail, wenn der Build bereit ist.

### Schritt 9: Interne Gruppe und Installieren

[Anleitung von Apple](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)

1. App Store Connect, **Apps**, deine App, **TestFlight**. Neben **Internal Testing** auf **+**, Name `Ich`, **Enable automatic
   distribution** angekreuzt lassen, **Create**.
2. In der Gruppe **Invite Testers**, nur dich selbst ankreuzen, **Add**.
3. Steht der Build nicht von selbst in der Gruppe: **Add Builds** und ihn auswählen.
4. Auf dem iPhone [TestFlight](https://apps.apple.com/de/app/testflight/id899247664) aus dem App Store laden, mit demselben
   Apple-Konto.
5. Die Einladung aus der Mail auf dem iPhone öffnen, annehmen, **Installieren**.
6. In TestFlight steht die Buildnummer. Sie muss die aus dem Lauf auf GitHub sein.

Interne Tester sind Personen mit einem Zugang zu deinem App Store Connect, höchstens 100. Freunde ohne Zugang wären externe
Tester. Dafür prüft Apple die App vorher, und diese Builds sind dafür absichtlich gesperrt. Das wäre ein eigener Schritt.

## Teil 2: Jede weitere Version

1. Der neue Stand ist in `main`, **Prüfung** und **iOS** sind grün. Ist **iOS** für diesen Stand nicht gelaufen, unter
   **Actions**, **iOS**, **Run workflow** für `main` starten.
2. **Actions**, **TestFlight**, **Run workflow** ohne Kästchen, freigeben.
3. Auf Apples Mail warten, in TestFlight **Aktualisieren**.

Ein Build in TestFlight läuft 90 Tage. Danach einfach einen neuen hochladen. Die Buildnummer zählt von selbst weiter. Die Version
davor (wie `1.0`) steht als `MARKETING_VERSION` im Xcode-Projekt und wird dort geändert.

## Teil 3: Funktionen einschalten

Alle drei sind am Anfang aus, und die App läuft ohne sie. Schalte eine nach der anderen ein und probiere sie auf dem iPhone. Alle
brauchen eine Serverfassung mit den App-Teilen und die Migration `0016_app.sql`. Beides bringt Claude nach deinem Ja online.

Diese Werte bekommt der **Server** bei Cloudflare, nicht GitHub:

| Name am Server | Wofür | Woher |
| :--- | :--- | :--- |
| `APPLE_TEAM_ID` | alle drei | Dieselbe Team ID wie oben |
| `APPLE_BUNDLE_ID` | alle drei | Dieselbe App-Kennung wie `IOS_BUNDLE_ID` |
| `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Mit Apple anmelden | Schlüssel mit "Sign in with Apple" |
| `APNS_KEY_ID`, `APNS_PRIVATE_KEY` | Mitteilungen | Schlüssel mit "Apple Push Notifications service (APNs)" |

So kommen sie hin, in der PowerShell im Projektordner. Einen kurzen Wert fragt der Befehl ab, einen Schlüssel gibst du aus der
Datei weiter:

```powershell
npx wrangler secret put APPLE_TEAM_ID
npx wrangler secret put APPLE_BUNDLE_ID
npx wrangler secret put APPLE_KEY_ID
Get-Content -Raw "$HOME\PokerClub-Schluessel\AuthKey_APPLE.p8" | npx wrangler secret put APPLE_PRIVATE_KEY
npx wrangler secret put APNS_KEY_ID
Get-Content -Raw "$HOME\PokerClub-Schluessel\AuthKey_APNS.p8" | npx wrangler secret put APNS_PRIVATE_KEY
```

**Achtung:** Jeder dieser Befehle stellt den Server neu online und beendet laufende Hände. Mach es, wenn niemand spielt. Es geht
auch im Cloudflare-Dashboard beim Worker unter **Settings**, **Variables and Secrets**.

Für jede Funktion ist die Reihenfolge gleich:

1. **App-Kennung:** [developer.apple.com/account](https://developer.apple.com/account), **Identifiers**, deine App, die Funktion
   ankreuzen, **Save**, **Confirm** ([Anleitung](https://developer.apple.com/help/account/identifiers/enable-app-capabilities/)).
2. **Schlüssel und Server:** siehe unten.
3. **Schalter:** bei GitHub in `ios-testflight` die Variable auf `YES`.
4. **Neues Profil:** Die Änderung in Punkt 1 macht das alte Profil ungültig. Deshalb einmal **TestFlight** mit dem Kästchen
   **Zertifikat und Profil anlegen** starten.
5. **Neuer Build:** noch einmal ohne Kästchen starten und auf dem iPhone ausprobieren.

### Mitteilungen (Push)

- Funktion bei der App-Kennung: **Push Notifications**.
- Schlüssel: links **Keys**, **+**, Name `PokerClub Push`, **Apple Push Notifications service (APNs)** ankreuzen, **Configure**:
  Umgebung **Sandbox & Production**, **Team Scoped**. Laden und als `AuthKey_APNS.p8` ablegen. Die Key ID ist `APNS_KEY_ID`
  ([Anleitung](https://developer.apple.com/help/account/keys/create-a-private-key/)).
- Schalter: `PC_FEATURE_PUSH`.
- Probe: in der App Mitteilungen einschalten, App schließen, sich vom PC aus an einen Tisch einladen.

### Mit Apple anmelden

- Funktion bei der App-Kennung: **Sign in with Apple**, als **primary App ID**.
- Schlüssel: **Keys**, **+**, Name `PokerClub Anmeldung`, **Sign in with Apple** ankreuzen, **Configure**, deine App auswählen. Laden
  und als `AuthKey_APPLE.p8` ablegen. Die Key ID ist `APPLE_KEY_ID`
  ([Anleitung](https://developer.apple.com/help/account/capabilities/create-a-sign-in-with-apple-private-key/)).
- Schalter: `PC_FEATURE_APPLE`.
- Probe: in der App mit Apple anmelden, abmelden, wieder anmelden. Es muss dasselbe Konto sein.

### Einladungslinks öffnen die App

- Funktion bei der App-Kennung: **Associated Domains**. Einen Schlüssel braucht es nicht, nur `APPLE_TEAM_ID` und
  `APPLE_BUNDLE_ID` am Server.
- Probe vorher: `https://pokertable.pokertable.workers.dev/.well-known/apple-app-site-association` zeigt im Browser deine
  App-Kennung und keine Fehlermeldung.
- Schalter: `PC_FEATURE_LINKS`.
- Probe: einen Tischlink in WhatsApp oder in den Notizen antippen. Direkt in die Adresszeile von Safari getippt öffnet er
  absichtlich die Webseite. Apple holt die Datei vom Server mit Verzögerung; geht es nicht sofort, am nächsten Tag noch
  einmal probieren und die App vorher neu installieren.

## Wenn das Zertifikat abläuft

Zertifikat und Profil gelten ein Jahr. Der Lauf zeigt die verbleibenden Tage und warnt ab 30. Eine schon installierte App läuft
weiter, nur neue Builds gehen dann nicht mehr ([Apple](https://developer.apple.com/support/certificates/)).

1. Prüfen, dass die Mitgliedschaft bezahlt ist.
2. Nach dem Ablauf einmal **TestFlight** mit dem Kästchen **Zertifikat und Profil anlegen** starten. Der alte
   `CERTIFICATE_PRIVATE_KEY` bleibt. Vor dem Ablauf ändert der Lauf nichts, weil noch ein gültiges Zertifikat da ist.
3. Danach wie immer ohne Kästchen.

Ist `ios_zertifikat` verloren oder bekannt geworden: Schritt 5 neu, `CERTIFICATE_PRIVATE_KEY` bei GitHub ersetzen, dann das
Kästchen. Lehnt Apple ein weiteres Zertifikat ab, gibt es zu viele. Dann unter **Certificates** das alte "Apple Distribution" selbst
löschen. Installierte Builds laufen weiter, noch nicht eingereichte Builds kann Apple als ungültig markieren.

## Wenn etwas nicht geht

| Was du siehst | Was dahinter steckt |
| :--- | :--- |
| Kein **TestFlight** unter Actions oder kein **Run workflow** | Der Ablauf ist noch nicht in `main` |
| "Dieser Stand darf noch nicht zu TestFlight" | Prüfung oder iOS ist für genau diesen Stand nicht grün. Der Text sagt, welche |
| "TestFlight nimmt nur den Branch main" | Bei **Use workflow from** war etwas anderes gewählt |
| "TestFlight ist noch nicht eingerichtet", darunter Namen | Diese Werte fehlen in `ios-testflight` oder haben die falsche Form |
| Der Lauf wartet ewig | Er wartet auf deine Freigabe: **Review deployments** |
| Die Freigabe ist grau | **Prevent self-review** ist an (Schritt 6) |
| "401" oder "NOT_AUTHORIZED" | Key ID, Issuer ID und `.p8` gehören nicht zusammen, oder der Schlüssel ist widerrufen |
| "403" oder "FORBIDDEN" | Der Schlüssel hat nicht die Rolle Admin, oder in App Store Connect wartet ein neuer Vertrag unter **Business** |
| "Apple kennt die App-Kennung nicht" | Schritt 2 fehlt, oder `IOS_BUNDLE_ID` ist anders geschrieben |
| "gehören nicht zur selben App" | `IOS_APP_ID` ist nicht die Nummer aus Schritt 3 |
| "kein gültiges Zertifikat oder kein gültiges Profil" oder "Kein Profil passt" | Einmal mit Kästchen starten (Schritt 7). Kommt es auch dann, bei Apple unter **Profiles** das alte Profil der App löschen und wiederholen |
| "Das Zertifikat ist nicht gültig" | Es ist abgelaufen und steht noch bei Apple. Unter **Certificates** löschen, dann mit Kästchen starten |
| "Xcode … liegt nicht unter" | GitHub hat seine Macs erneuert. Claude trägt die neue Fassung ein und prüft sie |
| "Der Upload ist nicht bestätigt" | Erst in App Store Connect unter TestFlight nach dieser Buildnummer sehen, dann neu starten |
| Upload grün, in TestFlight nichts zu sehen | Verarbeitung abwarten, Mail von Apple lesen, Build in die Gruppe legen, richtige Buildnummer prüfen |
| "Missing Compliance" beim Build | Apple fragt nach Verschlüsselung. Die App sagt schon selbst, dass sie nur die übliche sichere Verbindung nutzt. Fragt Apple trotzdem, vor der Antwort Claude fragen |
| Lobby da, aber kein Tisch | Die Serverteile für die App sind nicht online |

Hilft das nicht, schicke Claude den Link zum Lauf auf GitHub. Die Protokolle dort enthalten keine Schlüssel.
