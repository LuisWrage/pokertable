# Die iPhone-App

Die App ist dieselbe Seite wie im Browser, nur fest eingepackt: Bilder, Schrift und Programm liegen auf dem iPhone,
gespielt wird auf demselben Server wie im Web. Wer die App hat, sitzt also mit allen anderen am selben Tisch.

Was es gibt und was noch fehlt:

- **Ohne Apple-Mitgliedschaft:** GitHub baut die App auf einem Mac, startet sie auf einem simulierten iPhone und spielt eine
  echte Runde gegen einen zweiten Browser. Das kostet nichts, weil das Projekt öffentlich ist
  ([Kosten bei GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).
- **Mit Apple-Mitgliedschaft:** derselbe Stand kommt über TestFlight auf dein iPhone. Wie das einmal eingerichtet wird, steht
  in [TESTFLIGHT.md](TESTFLIGHT.md). Bis dahin weigert sich der Ablauf und nennt die Namen dessen, was fehlt. Was der
  öffentliche App Store darüber hinaus verlangt, steht in [STORE.md](STORE.md).
- **Bis dahin auf dem iPhone spielen:** die Seite in Safari öffnen, Teilen, "Zum Home-Bildschirm".

Die App läuft auf iPhones ab iOS 16.4 (iPhone 8 und neuer).

## Wie die Teile zusammenhängen

| Teil | Wo | Was es macht |
| :--- | :--- | :--- |
| Die Seiten | `src/`, gebaut nach `dist-ios/` | Dieselben wie im Web, mit der festen Adresse des Servers |
| Die Hülle | `ios/` | Das Xcode-Projekt: Symbol, Startbild, Schlüsselbund, Anmeldung, Mitteilungen |
| Der Server | `worker/`, `party/` | Lässt die App durch eine eigene Tür herein (`worker/appDoor.ts`) |
| Die Prüfung | `.github/workflows/ios.yml` | Läuft nach jedem Hochladen, das die App betrifft |
| Der Weg zu TestFlight | `.github/workflows/ios-testflight.yml` | Nur von Hand, nur vom Branch `main`, nur nach grünen Prüfungen |
| Die Arbeit dahinter | `scripts/ios/` | Kleine Programme, die beide Abläufe benutzen |

## Die Prüfung lesen

Auf GitHub oben **Actions**, links **iOS**, dann den obersten Eintrag öffnen. Vier Schritte zählen:

| Schritt | Grün heißt |
| :--- | :--- |
| Kompilieren für echte iPhones | Die App lässt sich für ein iPhone bauen und kennt nur den echten Server |
| Kompilieren für den Simulator | Die Testfassung lässt sich bauen |
| Start und Lobby | Die App startet, die Lobby erscheint, die Knöpfe reagieren |
| Spiel über das Netz | App und zweiter Browser haben an einem echten Tisch Hände gespielt, auch nach einer Pause der App. Eine Anmeldung über das Browserfenster von iOS bleibt nach einem Neustart bestehen. Beim Spielen ist im simulierten iPhone "Bewegung reduzieren" an, weil der Mac bei GitHub fliegende Karten nur mühsam zeichnet |

Ganz unten unter **Artifacts** liegt `ios-bilder-und-protokolle`: Bilder vom simulierten iPhone und gekürzte Protokolle, sieben
Tage lang. Eine App zum Installieren ist absichtlich nicht dabei. Eine Simulator-App läuft auf keinem echten iPhone.

Ein grüner Lauf beweist nicht, dass alles auf deinem iPhone gut aussieht und sich gut anfühlt. Das zeigt erst TestFlight.

Steht ein Lauf nach 15 Minuten auf "cancelled", hatte GitHub keinen freien Mac. Dann unter **Actions**, **iOS** auf **Run
workflow** gehen und als Mac `macos-26-intel` wählen, den zweiten kostenlosen.

## Die App ohne Mitgliedschaft auf dem eigenen iPhone

Der Ablauf **App-Datei** baut `PokerClub.ipa` für echte iPhones, ohne Signatur. Auf GitHub unter **Actions**, **App-Datei** den
letzten grünen Lauf öffnen und ganz unten unter **Artifacts** `PokerClub-iPhone` laden. Ein Programm auf dem PC, das Apps mit
einem kostenlosen Apple-Konto signiert, spielt sie per Kabel auf.

- Apple lässt so eine App [7 Tage](https://developer.apple.com/support/compare-memberships/) laufen, höchstens drei Apps auf
  einem iPhone. Danach neu aufspielen.
- Mitteilungen, Anmelden mit Apple und Links, die die App öffnen, gibt es so nicht.
- Die App trägt die Test-Kennung. Die endgültige Kennung dort **nicht** eintragen: Sie könnte dann an dem kostenlosen Konto hängen bleiben.
- Das ersetzt TestFlight nicht. Für Freunde und auf Dauer braucht es die Mitgliedschaft.

## Befehle für Windows

Im Ordner des Projekts, in der PowerShell. Nichts davon berührt die echte Seite oder Apple.

| Befehl | Was passiert |
| :--- | :--- |
| `npm run build:ios` | Baut die Seiten der App nach `dist-ios/` |
| `node scripts/qa/app-local.mjs` | Spielt mit den Seiten der App gegen den eigenen Server: Tisch mit einem Browser, Verbindungsabbruch, Links, Anmeldung. Braucht `npm run dev` in einem zweiten Fenster |
| `npx vitest run tests/iosDelivery.test.ts` | Prüft die Abläufe und die Programme dahinter |
| `node scripts/ios/preflight.mjs` | Sagt, welche Einstellungen für TestFlight fehlen, wenn sie als Umgebungsvariablen gesetzt sind. Zeigt nie einen Wert |

Die App selbst lässt sich unter Windows nicht bauen, das geht nur auf einem Mac. Den stellt GitHub.

Der zweite Spieler lässt sich auch auf dem eigenen Computer ausprobieren:

1. `npx vite build` und danach `npm run dev`
2. In einem zweiten Fenster `node scripts/ios/partner.mjs`
3. http://localhost:8787 öffnen, einen privaten Tisch erstellen und sich setzen
4. In einem dritten Fenster den Code dieses Tisches einsetzen:
   `Invoke-RestMethod http://localhost:7788/join -Method Post -Body '{"code":"CLUB-ABCDE"}'`

"Partner" setzt sich dazu und checkt oder callt, bis das Fenster mit Strg+C geschlossen wird.

## Regeln, die bleiben

- Schlüssel stehen nur an den Orten aus der Tabelle in [TESTFLIGHT.md](TESTFLIGHT.md), nie im Projekt, nie im Chat.
- Der TestFlight-Ablauf reicht nichts zur Prüfung bei Apple ein, lädt niemanden ein und widerruft nichts. Seine Builds sind als
  "nur intern" gekennzeichnet. Apple lässt sie dann weder für externe Tester noch für den App Store zu.
- Die Protokolle eines öffentlichen Projekts kann jeder lesen. Die Programme nehmen deshalb Namen, Mailadressen und Schlüssel
  heraus.
- Geht der Server neu online, enden laufende Hände auch für die App. Alte Fassungen der App sprechen weiter mit dem neuen
  Server, deshalb darf der Server nichts streichen, was eine installierte App noch braucht.
