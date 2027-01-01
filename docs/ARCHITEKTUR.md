# Wie die Seite aufgebaut ist

Für alle, die verstehen wollen, was wo passiert, auch ohne zu programmieren.

## Das Bild in einem Satz

Der Browser zeigt nur, der Server entscheidet. Karten mischen, Einsätze prüfen, Gewinner bestimmen: Das alles macht
der Server und schickt jedem Spieler nur das, was dieser sehen darf.

```
Browser (src/)  ──Aktion──▶  Eingang (worker/)  ──▶  Tisch (party/)  ──fertige Hand──▶  Datenbank (D1)
      ▲                                                  │
      └────────────── was dieser Spieler sehen darf ─────┘
```

## Die vier Teile und was sie teilen

**1. Die Seite im Browser (`src/`).** Lobby, Tisch, Atelier. Sie bekommt nach jeder Aktion den neuen Stand des Tisches
und macht daraus Bewegung: Karten fliegen, Chips rutschen, Zahlen zählen hoch, wenn die Chips angekommen sind. Tisch und
Atelier werden erst nach der Lobby geladen, damit die Startseite schnell da ist.

**Floppy, der kleine Croupier (`src/croupier/`, `src/components/croupier/`).** Er erklärt neuen Spielern das Spiel. Er liest
nur, was der Browser ohnehin weiß, und spielt nie für jemanden.

| Frage | Datei |
| :--- | :--- |
| Wie weit ist dieser Spieler? | `intro` (die Regel: 10 Hände oder „Hab ich verstanden“), `introProgress` (gemerkt auf dem Gerät, mit Konto auch dort) |
| Was erklärt er wann? | `lessons` (welche Erklärung gerade passt), `useLessons` (eine nach der anderen), `lessonWords` (alle Texte) |
| Wo steht er, was wird beleuchtet? | `screen` (was wo auf dem Bildschirm liegt), `places` (sein Platz und der Zettel), `stage` (rollen, hüpfen, Licht) |
| Wie sieht er aus? | `figure` (seine Haltungen, sein Gesicht); die Bilder macht `scripts/build-floppy.py` aus dem Foto in `scripts/floppy/` |
| Wer landet in der Einführungsrunde? | `introRound` |
| War mein Call richtig? | `src/replay/callTip` (die Antwort), `shared/replay/lostCall` (welche Hand die Frage verdient). Nur nach einer verlorenen Hand und nur auf Nachfrage: bei Floppy, bis die nächste Hand beginnt, und später im Menü unter „Deine letzten Hände“ |

**Tische aus dem Atelier.** Der Tisch „Indigo“ gehört allen. Wer selbst einen Tisch erstellt, privat oder öffentlich, kann
einen anderen wählen, zum Beispiel „Heritage Grün“. Der Server prüft die Wahl beim Erstellen (`party/roomConfig.ts`) und
merkt sie sich mit den Regeln des Tisches (`tableSkinId`), deshalb sehen alle am Tisch denselben. Die festen Clubrunden
sind immer Indigo. Die Bilder baut `scripts/build-table-skins.py` auf den Umriss des Indigo-Tisches; welche es gibt, steht in
`shared/config/catalog.config.ts`.

**2. Der Eingang (`worker/`).** Läuft bei Cloudflare und verteilt Anfragen: an einen Tisch, an die Tischsuche
(`matchDirectory.ts`), an die Anmeldung (`accounts.ts`), an Freunde und Partys (`social.ts`, `socialHub.ts`) oder an die fertigen Dateien der Seite.

**3. Ein Tisch (`party/`).** Jeder Tisch ist ein eigenes kleines Programm mit eigenem Speicher. Sein Code verrät, was er
ist: `CLUB-…` ist ein selbst erstellter Tisch, `CASUAL-…` eine der ständigen öffentlichen Runden, `COMP-…` ein
Competitive-Tisch, `INTRO-…` die Einführungsrunde eines neuen Spielers: eine öffentliche Runde mit Bots, in der er keine
eigene Uhr hat und die nicht für Rangpunkte zählt. Er ruft die Pokerregeln aus `shared/engine/` auf,
lässt die Uhr laufen, setzt Bots dazu und merkt sich fertige Hände. `pokerTable.ts` ist nur die Tür nach außen; das Spiel
liegt in `party/table/`, eine Datei je Thema:

| Thema | Dateien |
| :--- | :--- |
| Wer dabei ist | `connections` (Verbindungen, Passwort), `seating` (hinsetzen, aufstehen), `chairs` (wer welchen Platz bekommt), `hostControls` (Rechte des Hosts), `setup` (Regeln des Tisches) |
| Die Hand | `dealing` (austeilen), `threeCards` (Drei-Karten-Regel), `betting` (Setzrunden), `handEnd` (Showdown, Auszahlung), `reveal` (Karten zeigen), `settlement` (Buchung), `phaseClock` (die Uhr, die eine Pause anhält) |
| Bots | `bots` (kommen und gehen), `arrivals` (wann), `companions` (simulierte Freunde, die jemand mitbringt), `botNaming`, `botTurns` (spielen), `botSocial` (Sticker, Tomaten) |
| Drumherum | `competitive` (Abwesenheit, Rauswurf, Abrechnung), `challenges` (Siege für die Konten zählen), `matchmaking` (Tischsuche), `emotes`, `messages` (was Spieler schicken), `view` (was jeder sehen darf) |
| Gemeinsam | `table` (der Tisch, der alles verbindet), `model` (Daten), `options` (Zeiten und Grenzen) |

**Gemeinsames (`shared/`).** Was Browser und Server beide brauchen, liegt hier und nur hier: die Pokerregeln (`engine/`), die
Nachrichten zwischen beiden (`types/protocol.ts`), was man tragen kann (`cosmetics/`), Ligen und Saison (`competitive/`),
Challenges (`challenges/`). `shared/` kennt weder Seite noch Server, und die beiden greifen nie ineinander; der Linter prüft das.

**4. Die Datenbank (D1, `migrations/`).** Vier Dinge liegen dort: jede fertige Hand der Competitive-Tische, die Konten,
je Konto und Saison die Rangpunkte mit den Challenges und Zahlen, und die Freundeslisten. Private Runden werden nicht gespeichert.

## Webseite und iPhone-App

Beide entstehen aus demselben `src/`. Was ein Gerät anders macht, hat zwei Fassungen mit denselben Namen: `src/platform/web/` und
`src/platform/ios/` (Anmeldung, Links, Vibration, Mitteilungen, Teilen, Verbindung). Welche gilt, entscheidet der Bau
(`imports` in `package.json`, `--mode ios`). Im Programm der Webseite steckt deshalb nichts von der App.

Die Seiten der App liegen auf dem iPhone, sie kommen also nicht von unserer Adresse. Deshalb gibt es am Server eine eigene Tür
(`worker/appDoor.ts`): Sie lässt genau die Herkunft der App herein, tauscht deren Schlüssel gegen die normale Sitzung und
lehnt alles andere ab. Den Schlüssel bewahrt der Schlüsselbund des iPhones auf. Für jede Verbindung zum Tisch holt die App
eine Fahrkarte, die einmal gilt (`appTickets.ts`). Danach gelten dieselben Regeln wie für die Webseite.

| Teil | Dateien |
| :--- | :--- |
| Anmelden aus der App, auch mit Apple | `worker/appAccounts.ts`, `worker/appleSignIn.ts`, Tabellen aus `migrations/global/0016_app.sql` |
| Mitteilungen auf das iPhone | `worker/apns.ts`, Auswahl und Texte wie bei der Webseite |
| Die Hülle | `ios/`, alles Weitere in [docs/ios](ios/README.md) |

iOS schickt die App schlafen, ohne es der Seite zu sagen. Die App fragt den Tisch deshalb nach jeder Rückkehr nach einem
Lebenszeichen und verbindet sich neu, wenn keines kommt (`src/room/lifeSign.ts`).

## Eine Hand, Schritt für Schritt

1. Der Server mischt und gibt aus. Jeder Browser bekommt nur die eigenen Karten; die anderen sind für ihn „verdeckt“.
2. Wer dran ist, tippt auf einen Knopf. Der Browser schickt „Hand 17, Zug 4: Raise auf 60“.
3. Der Server prüft: richtiger Spieler, richtige Hand, richtiger Zug, erlaubter Betrag? Eine doppelt gesendete Aktion
   zählt nur einmal. Dann ändert er den Stand und schickt ihn an alle, für jeden passend geschwärzt.
4. Läuft die Uhr ab, checkt der Server für den Spieler oder foldet, wenn Checken nicht geht.
5. Am Ende teilt er den Pot, auch mit Side Pots, und beginnt nach einer Pause die nächste Hand.
6. An Competitive-Tischen schreibt er die Hand erst in seinen eigenen Speicher und schickt sie dann an die Datenbank.
   Klappt das nicht, versucht er es wieder. Eine Hand kommt genau einmal an.
7. An allen öffentlichen Tischen zählt der Server die Hand für jedes angemeldete Konto (siehe „Rangpunkte und Challenges“).

### Die Drei-Karten-Regel

Ein öffentlicher Tisch kann sie beim Erstellen einschalten (`threeCardRule`), sonst gibt es sie nicht. Vor jeder Hand
wählt der Dealer 2 oder 3 Karten und hat dafür 3 Sekunden, ohne Antwort sind es 2. Bei drei Karten legen alle
gleichzeitig eine weg, bevor gesetzt wird. Nach 10 Sekunden nimmt der Server die schwächste. Ab dann ist es eine
normale Hand mit zwei Karten. Die weggelegte Karte bekommt niemand sonst zu sehen, und so eine Hand zählt nicht für
Challenges und Zahlen im Spielerfenster. Alles dazu steht in `party/table/threeCards.ts`, am Tisch in
`src/hooks/useThreeCardHand.ts` und `src/components/table/ThreeCards.tsx`.

## Rangpunkte und Challenges

Rangpunkte (RP) gibt es nur mit Konto, und nur der Server zählt sie. Wer an einem Tisch sitzt, liest der Eingang aus der
Anmeldung und sagt es dem Tisch; was der Browser behauptet, zählt nicht.

- **Competitive** geht nur mit Konto. Den Platz vergibt immer die Tischsuche, ein ausgedachter Tisch-Code öffnet nichts.
  Die simulierten Gegner kommen aus der Liga, für die der Tisch gemacht ist: Basalt Bronze, Aizome Silber, Hinoki Gold,
  Shogun ab Platin (`turnFor` in `party/social/persona.ts`).
- **Challenges** zählen an allen öffentlichen Tischen, Casual und Competitive, ab drei Spielern in der Hand. Private Runden
  zählen nicht, sonst könnten sich Freunde die Siege zuschieben, und die Einführungsrunde (`INTRO-…`) auch nicht: dort
  sitzen nur Bots, und niemand hat es eilig. Welche Hände, Stufen und Punkte es gibt, steht in
  `shared/challenges/handbook.ts` (Handbuch und Meilensteine) und `tasks.ts` (Tag und Woche), wann ein Sieg zählt in
  `party/challengeRules.ts`.
- **Eine Runde Competitive** bringt RP nach großen Blinds (`calculateSessionRpDelta`). Es zählt der beste Moment der Runde;
  was danach verloren geht, kostet nur einen Teil davon: Basalt 20, Aizome 50, Hinoki 80, Shogun 100 Prozent.
  Wer unter seiner Liga sitzt, bekommt für Gewinne die Hälfte und verliert so viel wie in seiner Liga (`rpRates` in
  `shared/competitive/tiers.ts`). Den besten Moment merkt sich der Tisch nach jeder Hand.
- **Neue Chips** für Competitive kosten RP: 5, 10, 15 oder 25 je Stufe für den größten Buy-In dort, jedes weitere Auffüllen
  am selben Tag einmal den Preis mehr (`shared/competitive/refill.ts`). Der Server zieht die RP ab (`worker/refill.ts`), das
  Guthaben selbst liegt noch im Browser. Die Lobby merkt sich jede Anfrage mit ihrer Kennung (`openRefills`): geht die Antwort
  verloren, kommen die Chips nach, sobald das Konto die Kennung nennt. Reichen die RP auf Basalt nicht, gibt es einmal in 24 Stunden
  1.500 Chips kostenlos. Die simulierten Spieler der Rangliste zahlen nichts, sie haben kein Guthaben.
- **Gebucht** wird in `worker/seasonBook.ts`. Jede Buchung hat eine Kennung und zählt einmal, auch wenn sie nach einem
  Fehler noch einmal kommt. Antwortet die Datenbank nicht, liegt die Buchung im Speicher des Tisches
  (`worker/keptBookings.ts`) und wird bis zu 14 Tage lang wiederholt, auch nach einem Neustart. Das Spiel läuft weiter.
- **Eine Saison** (`shared/competitive/season.ts`) beginnt für alle bei 0 RP. Saison 1 läuft bis zum 31. März 2027, danach
  dauert jede ein Vierteljahr. Tage und Wochen richten sich nach der deutschen Uhr.

## Freunde, Party und Spielerfenster

Ein Tipp auf einen Hocker, einen Namen in der Rangliste oder einen Freund öffnet das **Spielerfenster**
(`src/components/social/PlayerWindow.tsx`). Wen man angetippt hat und was er gespielt hat, weiß nur der Server
(`worker/players.ts`); der Browser nennt bloß den Platz.

- **Die Zahlen** (`shared/social/career.ts`) zählt der Tisch mit jeder Hand an öffentlichen Tischen, zusammen mit den
  Challenges (`party/careerRules.ts`). Private Runden zählen nicht. Ein guter Fold ist ein Fold nach dem Flop, bei dem der
  Showdown danach zeigt, dass die Hand verloren hätte.
- **Deine letzte Woche**: Im eigenen Fenster sagt ein Satz, was sich gegenüber der Woche davor verändert hat
  (`src/social/development.ts`). Der Server zählt dieselben Hände auch wochenweise mit (`shared/social/weeks.ts`) und gibt
  sie nur dem eigenen Konto. Unterschiede, die auch Zufall sein können, nennt der Satz nicht.
- **Die Liga** neben den RP rechnet der Server aus (`leagueAt`), denn Meister hängt auch vom Platz in der Rangliste ab. Die
  Hände in der Rangliste sind nur die Competitive-Hände dieser Saison, im Fenster zählen alle öffentlichen Tische.
- **Freunde** brauchen auf beiden Seiten ein Konto. Die Liste liegt in der Datenbank (`worker/friendBook.ts`). Wer gerade da
  ist, weiß `worker/socialHub.ts`: Jede offene Seite hält eine Leitung dorthin, und Anfragen, Einladungen und Antworten
  kommen darüber sofort an.
- **Rivalen**: Das Fenster eines Freundes sagt, wie viele Hände ihr zusammen gespielt habt, wer öfter gewinnt und wer den
  größten Pot geholt hat (`shared/social/rivalry.ts`). Gezählt wird am Tisch (`party/table/rivals.ts`), auch privat, denn
  Punkte gibt es dafür keine. Die Zahlen stehen in der Zeile des Freundes: Sie beginnen mit der Freundschaft und enden mit ihr.
- **Zuschauen**: Sitzt ein Freund an einem Tisch, meldet seine Seite den Tischcode an `worker/socialHub.ts`. Die Freunde
  erfahren nur, dass er spielt. Erst beim Tipp auf „Zuschauen“ fragt der Server am Tisch nach, ob er wirklich dort sitzt, und
  nennt den Code, ohne Einladungsschlüssel. Ein Tisch mit Passwort fragt danach. An einem Competitive-Tisch
  schaut man nur zu: Einen Platz gibt dort allein die Tischsuche (`chooseChair` in `party/table/seating.ts`), und Zuschauer
  halten den Tisch nicht am Laufen. Die Einführungsrunde ist ausgenommen. Ein simulierter Freund, der „gerade spielt“ und noch in keinem unserer Räume sitzt,
  bekommt dafür einen Platz in einer neuen öffentlichen Runde (`openRound` in `worker/matchDirectory.ts`).
- **Eine Party** (`party/social/parties.ts`) hat eine Person, die führt. Sitzt sie an einem Tisch, kommen die anderen nach.
  An Competitive-Tische kommt keine Party mit, dort dürfen Freunde nicht zusammen sitzen. „Herausfordern“ ist eine Party
  für zwei mit einem eigenen Tisch.
- **Simulierte Spieler** verhalten sich wie Konten (`party/social/persona.ts`). Aus dem Namen folgt alles: wann sie online
  sind, was sie gespielt haben, ob sie zusagen (65 von 100). Gespeichert wird davon nichts. Die Tischsuche weiß, wer von
  ihnen wo sitzt: Wer an einem Tisch spielt, ist nicht frei, und wer mit einer Party spielt, sitzt nirgends sonst.

## Eine Hand teilen

Jeder Tisch merkt sich seine letzten 50 Hände (`party/table/keptHands.ts`) und baut sie so nach, dass der Browser dieselben
Stände noch einmal bekommt (`shared/replay/handReplay.ts`). Abgespielt wird deshalb am echten Tisch
(`src/components/replay/`), nicht als Film.

- **Was drin ist:** nur, was am Tisch offen lag, und auf Wunsch die eigenen Karten. Ob eine Hand besonders war und wie der Satz
  darüber heißt, entscheidet `shared/replay/handMoment.ts`.
- **Gespeichert** wird eine Hand erst, wenn jemand sie teilt (`worker/handShelf.ts`). Mitspieler heißen „Spieler 2“, nur
  Freunde stehen mit Namen da, und nur solange sie Freunde sind.
- **Das Bild im Chat** setzt der Server aus fertigen Bausteinen zusammen (`worker/handPicture.ts`). Die Bausteine in
  `public/assets/preview/` macht `scripts/build-hand-preview.mjs`.
- **„Was hättest du getan?“** Wer die Hand eines anderen ansieht, wird an der größten Entscheidung gefragt
  (`shared/replay/decision.ts`). Die Antwort bleibt im Browser. Der Satz, wie die Hand ausging, steht erst am Ende da.

## Zeitreserve

Einmal pro Besuch am Tisch darf jeder für eine Entscheidung 30 Sekunden mehr nehmen (`game:moreTime`, `Betting.handleMoreTime`). Der
Knopf „30 s mehr“ erscheint erst in den letzten zehn Sekunden des eigenen Zugs. Ob jemand seine Reserve verbraucht hat, erfährt nur
diese Person selbst. Prüfen: `tests/timeReserve.test.ts`, `node scripts/qa/time-reserve.mjs`.

## Bei All-In zweimal austeilen

An privaten Tischen mit `config.runTwice` (im Formular voreingestellt, nicht im Turnier) fragt der Server nach einem All-In alle, die
noch in der Hand sind (`party/table/runTwice.ts`). Sagen alle innerhalb von 8 Sekunden ja, kommen die fehlenden Karten zweimal, vom
selben Stapel. Jedes Mal geht es um die Hälfte jedes Pots, ein einzelner Chip gehört zum ersten Mal. Bezahlt und gebucht wird die Hand
einmal am Ende. `lastHandLog.board` ist der zweite Tisch, `lastHandLog.twice` der erste und wer welche Hälfte gewonnen hat. Eine
geteilte Hand zeigt beide. Prüfen: `tests/runTwice.test.ts`, `node scripts/qa/run-twice-local.mjs [WxH] [WxH]`.

## Turnier am privaten Tisch

„Tisch erstellen“, „Spiel: Turnier“ gibt dem privaten Tisch feste Regeln (`shared/tournament/rules.ts`): alle beginnen mit 1.500 Chips,
die Blinds steigen alle 3 oder 5 Minuten, wer keine Chips mehr hat, ist raus, der Letzte gewinnt. Mit 5 Minuten spielen sechs
Leute ungefähr eine halbe Stunde. Der Server führt es in `party/table/tournament.ts`:

- Wer bei der ersten Hand sitzt, spielt mit. Danach setzt sich niemand mehr dazu, es gibt keinen Nachkauf und keine Hand ohne Turnier.
- Die Blinds steigen nur zwischen zwei Händen. Eine Pause hält die Uhr an.
- Wer weg ist oder aussetzt, bekommt weiter Karten, zahlt die Blinds und foldet nach kurzer Zeit. Wer aufsteht, ist raus.
- Verlieren zwei in derselben Hand, steht der vorne, der mehr Chips hatte.
- `state.tournament` trägt Stufe, Uhr und Plätze. Der Browser zeigt sie neben den Blinds (`TournamentStatus.tsx`), auf dem Stuhl, im
  Menü und im Rückblick (`src/tournament/standing.ts`). Ein Ergebnis erscheint erst, wenn die Chips beim Gewinner sind (`showdownStages.ts`).

Prüfen: `node scripts/qa/tournament-local.mjs [WxH] [WxH]` gegen `npm run dev`.

## Pokerabend planen und Benachrichtigungen

„Tisch erstellen“, „Beginn: Später“ eröffnet den privaten Tisch sofort und legt dazu einen Termin an (`worker/evenings.ts`).
Der Link heißt `/abend/<id>` und zeigt den Tisch dieses Abends: Wer zusagt, bekommt einen Stuhl.

- **Zusagen** geht mit Konto oder als Gast mit Namen. Dazu gibt es eine Kalenderdatei. Der Host kann verschieben und absagen.
  Ab 15 Minuten vorher führt die Seite an den Tisch. Geplant wird höchstens 28 Tage im Voraus, denn ein Tisch merkt sich seine
  Regeln 30 Tage. Drei Tage nach dem Abend löscht der Server ihn mit allen Zusagen.
- **Benachrichtigungen** (`worker/push.ts`, `src/push/pushStore.ts`, `public/push.js`) gibt es für drei Dinge: ein Freund ruft an
  den Tisch, ein Abend beginnt, wird verschoben oder abgesagt, jemand hat auf eine geteilte Hand geantwortet. Jeder schaltet sie
  je Gerät selbst ein. Auf dem iPhone geht das nur, wenn die Seite auf dem Home-Bildschirm liegt.
- **Der Schlüssel**, mit dem sich der Server bei Google, Apple und Mozilla ausweist, entsteht beim ersten Mal von selbst und
  liegt in der Datenbank (`push_key`). Wird er gelöscht, muss jeder seine Benachrichtigungen neu einschalten.
- **Erinnert** wird alle fünf Minuten: `wrangler.jsonc` weckt dafür den Server (`scheduled` in `worker/index.ts`).
- **Freunde, die nicht da sind,** kann man trotzdem einladen. Die Einladung gilt dann zehn Minuten. Ob jemand
  Benachrichtigungen hat, erfährt niemand.

## Kommen Spieler wieder?

Ob Spieler zurückkommen, zeigt diese Abfrage. Sie zählt Konten, die mindestens sieben Tage alt sind, und wie viele davon nach
sieben Tagen oder später noch an einem öffentlichen Tisch gespielt haben:

```
npx wrangler d1 execute LEDGER_DB --remote --command "SELECT count(*) AS konten, sum(gespielt >= created_ms + 604800000) AS wieder_da FROM (SELECT a.created_ms, (SELECT max(updated_ms) FROM account_seasons s WHERE s.account_id = a.id) AS gespielt FROM accounts a WHERE a.created_ms <= unixepoch() * 1000 - 604800000)"
```

## Der Abend: Rückblick, Einladung und „Heute“

- **Rückblick.** Private Tische führen in `party/table/evening.ts` mit, wie viele Hände es gab, welche die Hand des Abends war und wer den mutigsten Bluff gezeigt hat. Hinein kommt nur, was offen auf dem Tisch lag. Es reist als `evening` im Tischzustand mit, liegt also nur im Speicher des Tisches. `src/evening/recap.ts` macht daraus Sätze, `EveningRecap.tsx` die Seite, `picture.ts` das Bild zum Teilen (im Browser gezeichnet, es wird nichts hochgeladen).
- **Nächste Runde.** Wer sie eröffnet, meldet dem alten Tisch den neuen Code (`evening:next`). Alle, die noch da sind, bekommen das Angebot mitzukommen. Eröffnen zwei gleichzeitig, gilt der erste Tisch.
- **Einladungslinks.** `/room/<code>` läuft zuerst über den Worker: `roomPage` in `worker/linkPreview.ts` fragt den Tisch höchstens 0,7 s lang und setzt Host, Blinds und freie Plätze in die Vorschau. Bei Tischen mit Passwort fehlt der Name.
- **„Heute“.** `src/social/todayRows.ts` stellt zusammen, was es wirklich gibt: geplanter Abend, letzter Tisch, freie Freunde, Challenge des Tages, Hand der Woche. Wie viele Zeilen Platz haben, entscheidet `casualStart.css`; der Block ist so hoch wie sein Inhalt.

## Was wo gespeichert ist

| Was | Wo | Gut zu wissen |
| :--- | :--- | :--- |
| Laufende Hand, Stacks | Arbeitsspeicher des Tisches | weg, wenn der Tisch neu startet |
| Regeln eines selbst erstellten Tisches (Blinds, Passwort, Einladung) | Speicher des Tisches | bleibt 30 Tage nach dem letzten Besuch |
| Fertige Hände der Competitive-Tische | Datenbank | dauerhaft |
| Konto, Name, ausgerüsteter Look | Datenbank, wenn angemeldet | sonst nur im Browser |
| Wie weit jemand das Spiel gelernt hat | Browser, mit Konto auch die Datenbank | es zählt immer der höhere Stand |
| Rangpunkte, Challenges, Zahlen, vorzeitige Abbrüche | Datenbank, je Konto und Saison | Gäste haben keine |
| Freunde und offene Anfragen | Datenbank | verschwinden mit dem Konto auch aus den Listen der anderen |
| Partys und Einladungen | Speicher von `SocialHub` | eine Einladung gilt zwei Minuten |
| Die letzten 50 Hände | Arbeitsspeicher des Tisches | weg, wenn der Tisch neu startet |
| Geteilte Hände und ihre Sticker | Datenbank | ohne Konto 30 Tage, mit Konto die letzten 200 |
| Geplante Abende und Zusagen | Datenbank | bis drei Tage nach dem Abend |
| Benachrichtigungen eines Geräts | Datenbank und Browser | bis sie ausgeschaltet werden oder das Gerät nicht mehr antwortet |
| Bankroll, Sperren | **nur im Browser des Spielers** | lässt sich dort ändern, darf also nichts wert sein |
| Platz am Tisch | Browser, als geheimer Schlüssel | damit kommt man nach einem Abbruch zurück |
| Anmeldung in der App | Schlüsselbund des iPhones, am Server nur ihr Prüfwert | verschwindet beim Abmelden und nach einer Neuinstallation |

Die Saison-Rangliste ist ausgerechnet, nicht gespeichert: `shared/competitive/seasonField.ts` lässt erfundene Spieler nach den
echten Regeln spielen. Auch simulierte Freunde (`party/social/persona.ts`) und die Mitspieler, die öffentliche Tische füllen, sind Bots (`party/publicCrowd.ts`,
`party/botProfile.ts`, `shared/engine/botBrain.ts`).

## Online stellen (Deploy)

`npm run deploy` baut die Seite und stellt sie zusammen mit dem Server online. Das passiert dabei:

- **Laufende Hände enden sofort**, denn jeder Tisch startet neu. Selbst erstellte Tische behalten ihre Regeln und ihr
  Passwort, aber niemand sitzt mehr und die Chips sind weg. An Competitive-Tischen bekommt jeder sein Buy-In zurück, und
  die laufende Runde zählt nicht. Fertige Hände sind sicher.
- Etwa eine Minute lang antworten alte und neue Version gemischt. Fehlt in dieser Zeit eine Datei, lädt die Seite sich
  einmal selbst neu.
- Neue Dateien in `migrations/global/` kommen nicht von allein in die echte Datenbank. Sie müssen vorher eingespielt werden:
  `npx wrangler d1 migrations apply LEDGER_DB --remote`.

Der beste Zeitpunkt ist deshalb früh am Morgen. Rückgängig machen: `npx wrangler rollback` stellt die vorige Version wieder her.

## Wenn etwas nicht stimmt

- **Meldung eines Spielers nachvollziehen:** im Cloudflare-Dashboard unter Workers → pokertable → Logs. Der Server
  schreibt dort eine Zeile, wenn etwas schiefgeht, mit dem Code des Tisches, aber ohne Karten und Namen.
- **Hände kommen nicht in der Datenbank an:** `/ops/outbox/<Tisch>` zeigt den Stand und stößt den Versand wieder an. Der Weg ist
  nur offen, wenn das Geheimnis `OPS_TOKEN` gesetzt ist.
- **Die Seite zeigt „Neu laden“:** Dann ist im Browser etwas abgestürzt. Der Tisch läuft weiter, nach dem Neuladen sitzt man
  wieder am Platz.

## Wie geprüft wird

- **Regeln und Server:** `tests/`, darunter 9.800 Zufallshände mit Freunden, wechselndem Look und Leuten, die mitten in der
  Hand gehen (`handSimulation.test.ts`).
- **Im echten Browser:** `scripts/qa/run-all.mjs`. Die meisten Prüfungen spielen gegen einen nachgestellten Tisch, die mit zwei
  Konten (`account-flow`, `friends-local`, `challenges-local` und andere) gegen die ganze Seite aus `npm run dev`.
- **Die App:** `scripts/qa/app-local.mjs` prüft ihre Seiten im Browser, GitHub startet sie bei jedem Hochladen auf einem
  simulierten iPhone und spielt dort eine Hand (`.github/workflows/ios.yml`).
- **Lesbarkeit:** `scripts/qa/gallery.mjs` mit dem Wort `read` misst jede Schrift gegen das, was hinter ihr liegt.
- **Code:** `npm run lint` findet vergessene Antworten des Servers, Unbenutztes und verbotene Wege zwischen den Ordnern.

## Gestaltung

Farben, Glas, Ecken, Abstände, Schriftstufen, Schatten und Zeiten der Oberfläche und die Ebenen um den Tisch herum haben Namen
in `src/styles/design-tokens.css`, `tests/designTokens.test.ts` lässt keinen festen Wert daneben zu; wie Teile kommen und gehen, steht
in `src/config/motion.ts`, was man fühlt, in `src/utils/feel.ts`; ein durchsichtiger Anteil einer Farbe wird aus ihrem Namen gemischt (`color-mix`). Was auf dem
Tisch über wem liegt, steht in einer Liste in `table.css`. Was nur zu einem gezeichneten Stück gehört (Licht auf einer Karte, der Flug einer
Tomate), steht bei diesem Stück. `src/styles/index.css` legt die Reihenfolge der Dateien fest. Die Lobby kennt drei Bereiche: Handy hochkant, Handy quer
(niedriger als 520px) und breit, das ist alles andere. Hochkant stehen Spielen, Challenges, Rangliste und Atelier
am Fuß des Bildschirms (`LobbyTabs`), sonst alle fünf Ansichten oben in einer Kapsel (`LobbyNav`). Die Seiten zum Lesen haben ihren Kopf frei
vor dem Stein und alles darunter auf derselben Fläche wie das Menü (`.lc-read` in `lobbyReading.css`, das Atelier in `atelier.css`). Der Tisch wählt seine Anordnung in `utils/tableLayoutMode.ts`. Wie es aussehen soll, steht nach Themen sortiert in
`.claude/rules/kyoto-visual-lock.md`. Wo Karten, Chips und Hocker liegen, rechnen Skripte aus (`scripts/compute-zone-anchors.ts`,
`scripts/build-portrait-table.py`); diese Zahlen und Bilder werden nie von Hand geändert.
