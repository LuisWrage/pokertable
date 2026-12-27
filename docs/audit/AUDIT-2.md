# Qualitäts-Audit, Runde 2

Geprüft wird der Stand `d833415` (24.12.2026), gearbeitet wird auf dem Branch `audit/runde-2`.
Diese Datei ist das Gedächtnis der zweiten Runde. Die erste steht in [AUDIT.md](AUDIT.md); dort liegt auch die eine
gemeinsame Liste der offenen Fragen.

**Status:** `offen` · `behoben` (mit Nachweis) · `Frage` (Luis entscheidet, siehe [Offene Fragen](AUDIT.md#offene-fragen)) · `Fehlalarm` · `bleibt` (geprüft und begründet so gelassen)

**Schwere:** *kritisch* = falsches Spielergebnis, sichtbare fremde Karten, Datenverlust, Sicherheitslücke, Absturz · *hoch* = ein Spieler merkt es im normalen Spiel · *mittel* = Randfall oder Risiko · *niedrig* = Unsauberkeit

Die Buchstaben sind die Prüfbereiche des Auftrags, `2` steht für die zweite Runde.

## Ausgangslage (24.12.2026, `d833415`)

| Messung | Ergebnis |
| --- | --- |
| `npm run check -- --all` | 22 min 34 s: Typen und Regeln sauber, 1.552 Tests grün, 18 übersprungen |
| Browserprüfungen | 69 von 72 grün, 2 rot (`floppy … hand`, `accept-turn all 6,9`), 1 übersprungen (`webkit`, Treiber fehlte) |
| Prüfungen gegen `npm run dev` | 9 Skripte: 8 grün, `challenges-local` brach ab (2F-3) |
| Kein Programm | `text-audit.mjs` und `webdriver.mjs` sind nur Bausteine anderer Prüfungen |
| Größe | Start 422,6 kB (gepackt 135,1), Tisch 406,8 (135,5), Floppy 22,7 (9,1), Atelier 20,7 (6,3), Schalter 6,9 (2,9), CSS 243,3 (44,1) |
| Bilder pro Sekunde | ungebremst überall 60 bis 63; 4-fach gebremst: Handy Austeilen 40, Sticker 48, Fold 53, All-In 57; Desktop Austeilen 43, **Fold 29**, All-In 51 |
| Einmal-Analyse | 0 unbenutzte Dateien, 132 unnötige Exporte, 35 Import-Kreise, 18 doppelte Stellen (0,64 %) |

## Endstand (24.12.2026)

| Messung | Vorher | Nachher |
| --- | --- | --- |
| Tests | 1.552 grün | 1.580 grün, 18 übersprungen wie vorher |
| Browserprüfungen | 69 von 72 grün | 82 von 82 grün |
| `npm run check` | nicht gemessen | 5 min 39 s, davon 27 Browserprüfungen |
| `npm run check -- --all` | 22 min 34 s | 27 min 23 s (zehn Prüfungen mehr) |
| Größe in kB (gepackt) | Start 422,6 (135,1), Tisch 406,8 (135,5), Floppy 22,7, Atelier 20,7, CSS 243,3 (44,1) | Start 423,9 (135,6), Tisch 407,4 (135,7), Floppy 22,8, Atelier 20,7, CSS 254,1 (44,9) |
| Bilder pro Sekunde, ungebremst | überall 60 bis 63 | überall 61 bis 63 |
| Fold am Desktop, 4-fach gebremst | 33 im Mittel aus 8 Läufen | 34 im Mittel aus 8 Läufen, abwechselnd gemessen |
| Bilder | 56 Ansichten in 16 Größen | dieselben 896 noch einmal, verglichen: nur gewollte Änderungen |

Im großen Durchlauf am Ende waren sechs der 82 Prüfungen rot und wurden einzeln wiederholt, alle grün. Drei lagen an der
Prüfung und sind verbessert: `type-sizes` las gemischte Farben falsch, die Lesbarkeitsprüfung maß Text unter einem offenen
Fenster, `public-table-local` bekam den öffentlichen Tisch einer anderen Prüfung angeboten. Drei (`floppy … hand`, `perf`,
`webkit`) liefen, während nebenbei andere Messungen den Rechner auslasteten; `floppy … hand` läuft jetzt wie die beiden
anderen allein. Einzelne Bilder zeigen den Tisch mitten im Austeilen, wenn fünf Seiten zugleich fotografiert werden; das
gab es in den alten Bildern auch.

## Hält Runde 1 noch? (A)

- A-1 (Host entfernt einen All-In-Spieler) und C-1 (Abrechnung nur einmal): Reparatur probeweise entfernt, der jeweilige Test wird rot. Beide halten.
- C-3 (vorgemerkte Aktion aus der letzten Hand) und C-2 (zweiter Tab beendet die Partie): Reparatur in einer Kopie entfernt, `session-state.mjs` wird an genau diesen vier Stellen rot. Beide halten.
- A-2 (Small Blind muss nichts nachzahlen), B-1 (Kennung vergibt der Server), C-4 (kein Raise, den der Server ablehnt): Reparatur entfernt, der Test wird rot. Bei C-4 fehlte ein Test für den Browser-Teil, er heißt jetzt `tests/actionOptions.test.ts`.
- B-2 (inneres Verzeichnis von außen gesperrt), C-9 (keine Erstattung ohne Antwort), C-11 (kein Tonstau vor dem ersten Tippen), C-12 (der Ersteller bleibt Host), C-13 (eine gescheiterte Anfrage setzt niemanden allein an einen Tisch): Reparatur in einer Kopie entfernt, der jeweilige Test wird rot. Die übrigen hohen Funde aus Runde 1 wurden nicht einzeln zurückgebaut, sondern über ihre Browserprüfungen und Bilder nachgesehen.
- D-15 (gekürzte Namen): alle Texte im Hocker stehen seit PR 79 im festen Verhältnis zum Kreis; `seat-names.mjs` ist in 20 Größen grün. Sehr lange Namen enden weiter mit Auslassungszeichen, der volle Name steht im Spielerfenster.
- D-29 (Tablet hochkant): war falsch begründet, jetzt behoben (2F-1). D-66 bleibt wie beschrieben. G-18 (große Dateien): jetzt geteilt (2H-7). J-4 (Protokoll in jeder Nachricht): nachgemessen, eine Nachricht mit neun Spielern hat zu Beginn einer Hand rund 4 kB; bleibt.
- F-1 (Fold am Desktop): Ursache jetzt bekannt, siehe 2G-1.
- Der Durchlauf in WebKit (`webkit.mjs`, die Technik von Safari) ist grün: Lobby, Hinsetzen, eigene Hand, Drehen, Sticker, Desktop.
- Seit `cb9620b` geänderte Tests: 49 Dateien, 3.720 Zeilen dazu, 169 weg. Jede entfernte Zeile gehört zu einer Entscheidung von Luis (Bot-Zeichen, Coins, neue Setzgrößen, neue Verlustfaktoren, Name des Ateliers). Keine Prüfung wurde nur gelockert.

## Befunde

### B. Server und Regeln

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2B-1 | hoch | RP und Challenges einer Hand gingen verloren, wenn die Datenbank länger als 40 s nicht antwortete oder der Tisch in dieser Zeit neu startete (`worker/index.ts`). | Offene Buchungen lagen nur im Speicher und wurden dreimal versucht. | Sie liegen im Speicher des Tisches und werden bis zu 14 Tage wiederholt; jede trägt einen Schlüssel und zählt genau einmal. | behoben, `tests/keptBookings.test.ts` |
| 2B-2 | mittel | Die Zufallshände kannten weder Freunde noch Look noch das Weggehen mitten in der Hand. | Seit Runde 1 nicht mitgewachsen. | `tests/handSimulation.test.ts` spielt das jetzt mit. 9.800 Hände ohne Fehler. | behoben |
| 2B-3 | niedrig | Jahreswechsel, Zeitumstellung, Saisonende: gerechnet wird richtig, für die Woche über Neujahr fehlte ein Test. | – | Test ergänzt (`tests/germanTime.test.ts`). | Fehlalarm |
| 2B-4 | niedrig | Wird ein Konto gelöscht, während der Spieler noch sitzt, laufen seine Buchungen ins Leere. | Es gibt kein Ziel mehr. | – | bleibt (so gewollt: gelöscht ist gelöscht) |
| 2B-5 | mittel | Zwei eigene Konten an einem öffentlichen Tisch können sich Siege zuschieben und damit RP verdienen. | RP zählen gewonnene Hände, nicht wer dagegen sitzt. | Vorschlag in den offenen Fragen. | Frage |
| 2B-6 | hoch | Traf eine nachgeholte Buchung nach Mitternacht ein, sprang der Tagesstand zurück, und dieselbe Challenge zahlte noch einmal RP. Entstanden durch 2B-1, gefunden von der unabhängigen Endprüfung. | Jede Buchung setzte Tag und Woche auf ihren eigenen Zeitpunkt. | Ein vergangener Tag ersetzt nie den laufenden. | behoben, `tests/challengeProgress.test.ts` (vorher rot) |
| 2B-7 | mittel | Bei einem langen Ausfall mit vielen offenen Buchungen wartete der Tisch auf jede einzeln, je 40 s; der nächste Wecker stand erst danach. | – | Nach drei Konten ohne Antwort wartet der Rest, der Wecker steht vorher, die älteste kommt zuerst. | behoben, `tests/keptBookings.test.ts` (vorher rot) |
| 2B-8 | niedrig | Einführungsrunde ausnutzen, Tisch-Skin oder Liga-Rand fälschen. | – | Einführungsrunden zählen nichts (`introTable.test.ts`), einen Rand trägt nur ein Konto, das die Liga erreicht hat (`challengeTable.test.ts`), unbekannte Skins werden zum Haus-Tisch (`tableSkin.test.ts`). | Fehlalarm |

### C. Freunde, Party und Spielerfenster

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2C-1 | hoch | Simulierte Freunde lassen sich an jeden Tisch schicken, auch an fremde und an solche mit Passwort: `party/go` prüfte nur die Schreibweise des Tischcodes (`worker/socialHub.ts`). | Der Server fragte den Tisch nicht, ob der Anführer dort sitzt. | Der Tisch wird gefragt (`seats`), sonst `NOT_THERE`. Gilt auch für Einladungen mit Tisch. | behoben, `tests/socialHub.test.ts` „goes only where its leader sits“ |
| 2C-2 | hoch | Der gemeinsame Wecker (alle 45 s) lief nie ab, solange irgendjemand öfter schrieb: jede Anfrage stellte ihn neu. Antworten von Freunden und „wer ist da“ blieben für alle stehen. | `arm()` überschrieb einen früheren Wecker. | Ein früherer Wecker bleibt stehen. | behoben, Test „looks after everybody even if somebody writes every second“ |
| 2C-3 | hoch | Jeder Wechsel zwischen Lobby und Tisch las die Listen aller Freunde einzeln aus der Datenbank, ohne Bremse. Eine Seite konnte so beliebig viel Arbeit auslösen. | `tellFriendsOf` lief je Nachricht, `stateFor` je Freund mit drei Abfragen. | Höchstens alle drei Sekunden, alle Listen mit einer Abfrage. | behoben, Test „stays quiet when somebody changes places all the time“ |
| 2C-4 | mittel | Das Limit von 20 Anfragen je Stunde wurde erst nach dem Nachschlagen gezählt; gleichzeitige Anfragen kamen daran vorbei. Zwei schnelle Einladungen ergaben zwei Party-Kennungen. | Zwischen Prüfen und Zählen lagen Wartezeiten. | Gezählt wird vor der ersten Wartezeit, Anfragen eines Kontos laufen nacheinander. | behoben, Tests „are not asked by the hundred“ und „is one party…“ (vorher durch Lesen belegt, im Test nicht rot) |
| 2C-5 | mittel | Einladungen hatten kein Limit: man konnte jemanden pausenlos anklingeln. | – | 60 je Stunde. | behoben, Test „does not ring somebody by the hundred“ |
| 2C-6 | mittel | Nach dem Abmelden blieb die Live-Verbindung offen und zeigte weiter Freunde und Einladungen, auch in anderen Tabs. | Niemand sagte dem SocialHub Bescheid. | Abmelden schließt die Verbindungen des Kontos; wer noch angemeldet ist, kommt sofort wieder. Andere Tabs werden zum Gast. | behoben, Test „ends when somebody signs out…“ |
| 2C-7 | mittel | `/api/players/profile` ging ohne Anmeldung und ohne Bremse. Jeder erfundene Tischcode weckte einen neuen Tisch. | – | 90 Fenster je Minute und Adresse. | behoben, Test „can be opened only so often from one address“ |
| 2C-8 | mittel | Wer annimmt, konnte über die Höchstzahl von 100 Freunden kommen. | Geprüft wurde nur beim Fragen. | Auch beim Annehmen, und wer gefragt wurde, zählt schon als Platz: sagten alle zu, waren es sonst mehr. | behoben, zwei Tests: Test „are not more than fit on a list“ |
| 2C-9 | niedrig | Freunde ohne gewertete Hand hatten auf der Leitung `null` RP, wenn sie simuliert waren, und 0, wenn es ein Konto war. Damit ließ sich ein Bot erkennen. | Zwei Quellen, zwei Schreibweisen. | Immer 0. | behoben |
| 2C-10 | niedrig | Ein neunter Tab verdrängte den ältesten, der sich sofort wieder verband: endloser Wechsel. Ein eingeschlafenes Handy blieb „online“. | Kein eigener Schließgrund; keine Prüfung, ob die Seite noch antwortet. | Verdrängte Tabs verbinden sich erst, wenn man zu ihnen zurückkehrt. Stumme Leitungen werden geschlossen. | behoben, zwei Tests |
| 2C-11 | mittel | Wer auf einem Gerät nur den Namen ändert, schickt danach den alten Look zurück und löscht damit den neuen vom anderen Gerät (`src/account/accountSync.ts`). | Die Antwort des Servers wurde gemerkt, aber nicht angezogen. | Ein unveränderter Look übernimmt den des Kontos. | behoben, Test „takes over a look chosen on another device…“ |
| 2C-12 | hoch | Folgte eine Party dem Anführer an einen Tisch, wollten mehrere denselben Stuhl; alle außer einem blieben stehen. | Jeder rechnete selbst aus, welcher Stuhl frei ist. | Der Server vergibt den nächsten freien (`anySeat`). | behoben |
| 2C-13 | mittel | Mit zwei offenen Tabs zog der eine Tab die Party zum einen, der andere zum anderen Tisch, endlos. | Jeder Tab meldete seinen Tisch als Ziel. | Nur der Tab, in dem der Anführer ankommt, meldet es. | behoben |
| 2C-14 | mittel | Das Spielerfenster legte sich bei der Drei-Karten-Regel über die drei eigenen Karten. | Die drei Karten waren nicht als eigene Karten gekennzeichnet. | Gekennzeichnet. | behoben, `three-cards.mjs` öffnet jedes Fenster (vorher 3 rot) |
| 2C-15 | niedrig | Späte Antworten schlossen ein inzwischen anderes Fenster; alte Zeilen „ist an einem Tisch“ blieben stehen; „Herausfordern“ konnte mehrere Tische öffnen. | Antworten wurden nicht dem Fenster zugeordnet. | Zugeordnet, veraltete Zeilen fallen weg. | behoben |

### D. Oberfläche (Technik)

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2D-1 | hoch | Enter auf dem Stuhl eines Mitspielers öffnete sein Fenster **und** schickte den eingestellten Raise ab. | Die Aktionsleiste hörte auf jedes Enter der Seite. | Ein Enter, das schon etwas bedient, zählt nicht (`takesEnter`). | behoben |
| 2D-2 | mittel | Floppy in zwei Tabs erklärte doppelt; im Hintergrund liefen seine Uhren weiter. | Fortschritt nur je Tab, keine Pause. | Fortschritt wird geteilt, Uhren halten an. | behoben |
| 2D-3 | niedrig | Ohne Netz lud sich die Seite beim Nachladen eines Teils immer wieder neu. | Jeder Ladefehler galt als „neue Version“. | Ohne Netz kein Neuladen (`src/utils/appParts.ts`). | behoben |
| 2D-4 | mittel | 1366 x 768, 6 Plätze: das Aktionsfeld verdeckte den unteren Rand des Stuhls rechts unten um 6 Pixel (`accept-turn all 6,9` rot, Bild `6max-1366x768-turn`). | Seit den neuen Setzgrößen war das Feld 164 statt 150 hoch, die Rechnung in `tableLayoutMode.ts` ging weiter von 150 aus. | Abstände im Feld gestrafft, wieder 150. | behoben, Größe ist jetzt in der kurzen Prüfung |
| 2D-5 | hoch | Wer eine Einladung annahm, kam nicht in die Party (`friends-local.mjs`). | Mit der Antwort verschwindet die Tafel, die gefragt hat, und mit ihr der Weg in die Party. In dieser Runde beim Aufräumen von mir eingebaut und von der Prüfung gefunden. | Der Weg zählt auch ohne die Tafel. | behoben |
| 2D-6 | niedrig | Nach „Frag Floppy“ und Escape war der Fokus der Tastatur verloren. | Der Knopf, der das Fenster öffnet, verschwand, solange es offen war. | Er bleibt. | behoben, `keyboard.mjs` öffnet jetzt beide Fenster |

### E. Gestaltung

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2E-1 | hoch | „Freunde einladen“, Nachrichten von Freunden und „Verbindung verloren“ lagen auf eigenen Karten, Knöpfen oder der Zeile, wer am Zug ist. | Jedes Fenster hatte seine eigene Regel für den Platz. | Eine gemeinsame (`useWindowPlace`): Karten, Knöpfe und Statuszeile bleiben frei. Die verlorene Verbindung steht in der Statuszeile. | behoben, `overlays.mjs`, `connection-state.mjs` |
| 2E-2 | mittel | Floppy stand nach einer Hand auf den Knöpfen „Zeigen“. | Sein Platz kannte dieses Menü nicht. | Kennt es. | behoben |
| 2E-3 | mittel | Drei-Karten-Regel im Querformat: der Dealerknopf verschwand ganz unter den eigenen Karten. | Sein Platz war für zwei Karten gerechnet. | Er liegt darüber. | behoben, `three-cards.mjs` in sechs Größen |
| 2E-4 | mittel | „Tisch erstellen“ bei 667 x 375: „Weitere Optionen“ war abgeschnitten. | Knopf und Einstellungen teilten sich eine Spalte. | Der Knopf steht unter der Frage links. | behoben |
| 2E-5 | mittel | Lobby auf schmalen Handys: „Konto“ ragte aus dem Bild. | Die Abstände in der Kopfzeile gaben nicht nach. | Geben nach. | behoben, `lobby-top.mjs` |
| 2E-6 | niedrig | Challenges: Balken und Trennlinie lagen als doppelte Linie übereinander, der obere Rand schnitt hart ab. | – | Balken unter den Worten, weicher Rand. | behoben |
| 2E-7 | niedrig | Die Abrechnung nach Competitive erklärte Pflicht-Hände auch dann, wenn es nichts zu erklären gab. | Ein Satz ohne Bedingung. | Er steht nur, wenn ein Teil gesperrt ist. | behoben |
| 2E-8 | niedrig | Leere Fläche am Tisch bei 1024 x 768, dunklere Karten nach einem Fold, Rand der Rangliste und andere Hinweise der Gegenprüfung. | – | 69 Hinweise einzeln nachgesehen. | Fehlalarm oder so entschieden |

### F. Handy und Tablet

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2F-1 | mittel | D-29: Tablet hochkant, der Tisch füllte nur 56 % der Breite, Stühle und Schrift blieben auf Handygröße. | Nicht die Höhe, wie Runde 1 schrieb, sondern eine feste Obergrenze von 460 Pixeln (`MobilePortraitTable.tsx`). | Obergrenze weg; die Schrift am Tisch wächst mit. Jetzt 75 % bei 768 x 1024 und 82 % bei 820 x 1180. Mehr lässt die Höhe nicht zu. Am Handy ändert sich nichts. | behoben, acht Prüfungen in beiden Größen |
| 2F-2 | niedrig | Zeilen der Rangliste am Handy waren 43 statt 44 Pixel antippbar. | Die Haarlinie ging von den 44 ab. | 45 mit Linie. | behoben, `overlays.mjs` |
| 2F-3 | mittel | Die Prüfung `challenges-local.mjs` brach nach zwei Punkten ab, seit es Freunde gibt. | Sie verstand die Antwort „pong“ nicht. | Versteht sie. | behoben |

### G. Bewegung

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2G-1 | mittel | F-1: Fold am Desktop 20 bis 34 Bilder pro Sekunde bei vierfach gebremster CPU. | Aufgezeichnet: rund 40 % der Zeit malt der Testrechner das Bild ohne Grafikchip. Dazu sucht Chrome bei jedem Bild, was unter der ruhenden Maus liegt, und der Tisch zeichnet nach dem Klick drei- bis viermal neu. | Einzelne Effekte abzuschalten ändert nichts. Ungebremst 60 Bilder pro Sekunde. | bleibt, steht auf der Geräteliste |

### H. Vibecode

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2H-1 | mittel | Der Server holte 30 Dateien aus dem Ordner der Seite, eine davon aus einem React-Baustein. | Gemeinsames hatte keinen Ort. | Ordner `shared/`; der Linter verbietet jeden anderen Weg. | behoben |
| 2H-2 | mittel | Kein Werkzeug fand vergessene Antworten des Servers. | ESLint lief ohne Typen. | `oxlint` mit Typen: keine gefunden. Dauer 5 s. | behoben |
| 2H-3 | niedrig | 189 unbenutzte Exporte, eine unbenutzte Datei, Helfer für Coins, die nur ihr Test aufrief. | – | Entfernt; `knip` meldet neue. | behoben |
| 2H-4 | niedrig | Sieben Zufallsgeneratoren, vier doppelte Dateinamen, zwei Listen der Sticker. | – | Je einer; dieselben Zahlenreihen wie vorher. | behoben |
| 2H-5 | niedrig | 182 halb durchsichtige Farben standen als Zahl neben ihrem Namen. | Der Test prüfte nur deckende Farben. | Gemischt aus dem Namen. Bilder gleich, der Test lässt neue Zahlen nicht zu. Ausgenommen sind gezeichnete Stücke (`stickers.css`, `cosmetics.css`, `TableShowCards.tsx`). | behoben |
| 2H-6 | niedrig | Ebenen (`z-index`) standen als lose Zahlen in mehreren Dateien. | – | Zwei Listen, der Test hält sie fest. | behoben |
| 2H-7 | niedrig | G-18: `lobbyCraft.css` 1.431 Zeilen, `hud.css` 953, `portrait.css` 749, Atelier 730, Handy-Tisch 720, `RoomShell.tsx` 702. | – | Entlang der vorhandenen Abschnitte geteilt. Das gebaute CSS ist Byte für Byte dasselbe. Größte Datei jetzt 679 Zeilen (`seats.css`). | behoben |
| 2H-8 | niedrig | 35 Kreise zwischen Dateien, 18 doppelte Stellen (0,64 %), 10-mal `as unknown as`. | Kreise bestehen nur aus Typen; Zuweisungen stehen an der Grenze zu Cloudflare und zu Browser-Schnittstellen. | – | Fehlalarm |
| 2H-9 | niedrig | Tests, die Quelltext lesen (`designTokens`, `tableSkin`, `cosmeticsLoadout`, `tableEdgeGlow`). | Drei vergleichen fertige Bilder oder Zeiten mit den Zahlen im Code, einer ist die Regel für Farben und Ebenen. | – | bleibt, sinnvoll; `tableEdgeGlow` ist mit dem Randlicht im neuen Look entfallen (27.12.) |
| 2H-10 | niedrig | Unbenutzte CSS-Klassen und Bilder gesucht. | – | Keine gefunden; die sechs Verdachtsfälle werden aus Wortteilen zusammengesetzt. | Fehlalarm |

### I. Wörter

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2I-1 | niedrig | „Bankroll“, „Deine Chips“ und „Rangpunkte“, „Ranking Points“ für dasselbe; Sticker mit englischen Namen; „Kyoto“ in zwei Namen im Atelier. | – | Ein Wort je Sache, in der Wortliste festgehalten. | behoben |

### J. Bedienung

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2J-1 | mittel | Zu schwacher Kontrast: Meldung vor einem vollen Tisch, die Zahl auf „Call“, die RP einer Challenge am Tisch. | Bisher maß das niemand. | Heller. `contrast.mjs` misst jede Schrift gegen das Bild dahinter, 21 Ansichten bei jeder vollen Prüfung. | behoben |
| 2J-2 | niedrig | Vergrößerung auf 200 % (683 x 384): Lobby, Tisch erstellen, Atelier, Tisch, Menü, Spielerfenster. | – | Alles lesbar und erreichbar. | Fehlalarm |

### K. Geschwindigkeit

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2K-1 | niedrig | Startseite: 860 kB JavaScript und 254 kB CSS ungepackt (gepackt rund 270 und 45); Tisch, Atelier und die Bilder für den Tisch (1,9 MB) laden erst danach im Hintergrund. | – | Die Bilder passen zu ihrer Größe auf dem Schirm, die Schrift ist auf lateinische Zeichen beschränkt. | bleibt, gut |
| 2K-2 | mittel | Eine einzige Stelle weiß, wer online ist (`SocialHub`), eine einzige kennt alle Tische (`MatchDirectory`). | Einfachster Aufbau. | Geschätzt aus dem Code: 100 Spieler sind kein Problem, bei 1.000 fragt die Lobby rund 200-mal je Sekunde. Darüber muss die Tischsuche geteilt werden. | bleibt, erst bei Wachstum |

### L. Sicherheit und Betrieb

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2L-1 | mittel | Der Sicherheitskopf erlaubte Verbindungen zu jedem fremden WebSocket-Server (`connect-src 'self' wss:`). | Zu weit gefasst. | Nur noch die eigene Adresse. Eine eigene Domain muss dort eingetragen werden. | behoben, `public/_headers` |
| 2L-2 | mittel | Konto, Freunde, Party und Anmeldung hatten kein Limit für schreibende Anfragen. | – | 120 je Minute und Adresse (`worker/addressBudget.ts`). | behoben |
| 2L-3 | niedrig | Zwölf Tabellen werden von keinem Code benutzt: `orders`, `order_lines`, `provider_events`, `reversals`, `fulfilled`, `listings`, `catalog_versions`, `daily_rotation`, `pass_claims`, `pass_milestones`, `link_history`, `identities_v`. | Vorarbeit für einen echten Shop. | Nichts geändert. Vorschlag in den offenen Fragen. | Frage |
| 2L-4 | niedrig | Datenschutzseite gegen den Code gelesen: Freundeslisten, Zahlen je Konto, „wer ist online“, die letzten 24 Buchungen stimmen. Es fehlt, dass je Hand am Competitive-Tisch Chips und Uhrzeit gespeichert werden und wie lange. | – | Nur gemeldet (Rechtliches), offene Frage 2. | Frage |
| 2L-5 | niedrig | Migrationen 0009 bis 0011 gegen den Code gelesen: Spalten, Grenzen und Löschen mit dem Konto. | – | Passen zusammen. | Fehlalarm |
| 2L-6 | niedrig | Lässt sich ein Fehler nachvollziehen? 18 Stellen im Server schreiben eine Zeile mit Ereignis und Tischcode, ohne Karten und Namen (`worker/logFailure.ts`). | – | Reicht. | Fehlalarm |

## Beobachtungen ohne Handlungsbedarf

- Ein neues Konto auf einem Gerät übernimmt Name und Look, die dort schon gewählt waren.
- Etwa 70 statt der angestrebten 90 Prozent der Bots an öffentlichen Tischen tragen einen der wiederkehrenden Namen.
- `bot-life-local.mjs` (vier Minuten zuschauen und zählen) und `regular-names-local.mjs` (braucht eine leere Besetzung) laufen absichtlich nicht mit `run-all`; beide habe ich von Hand laufen lassen.
- Zwei Prüfskripte schlugen falsch an: `gallery.mjs` hatte eine erfundene Tischadresse, und die Lobby-Prüfungen hingen davon ab, ob nebenbei `npm run dev` lief. Beides ist behoben.
