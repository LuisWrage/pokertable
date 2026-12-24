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

## Hält Runde 1 noch? (A)

- A-1 (Host entfernt einen All-In-Spieler) und C-1 (Abrechnung nur einmal): Reparatur probeweise entfernt, der jeweilige Test wird rot. Beide halten.
- Seit `cb9620b` geänderte Tests: 49 Dateien, 3.720 Zeilen dazu, 169 weg. Jede entfernte Zeile gehört zu einer Entscheidung von Luis (Bot-Zeichen, Coins, neue Setzgrößen, neue Verlustfaktoren, Name des Ateliers). Keine Prüfung wurde nur gelockert.

## Befunde

### B. Server und Regeln

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2B-1 | hoch | RP und Challenges einer Hand gingen verloren, wenn die Datenbank länger als 40 s nicht antwortete oder der Tisch in dieser Zeit neu startete (`worker/index.ts`). | Offene Buchungen lagen nur im Speicher und wurden dreimal versucht. | Sie liegen im Speicher des Tisches und werden wiederholt, bis sie angekommen sind; jede trägt einen Schlüssel und zählt genau einmal. | behoben, `tests/keptBookings.test.ts` |
| 2B-2 | mittel | Die Zufallshände kannten weder Freunde noch Look noch das Weggehen mitten in der Hand. | Seit Runde 1 nicht mitgewachsen. | `tests/handSimulation.test.ts` spielt das jetzt mit. 9.800 Hände ohne Fehler. | behoben |
| 2B-3 | niedrig | Jahreswechsel, Zeitumstellung, Saisonende: gerechnet wird richtig, für die Woche über Neujahr fehlte ein Test. | – | Test ergänzt (`tests/germanTime.test.ts`). | Fehlalarm |
| 2B-4 | niedrig | Wird ein Konto gelöscht, während der Spieler noch sitzt, laufen seine Buchungen ins Leere. | Es gibt kein Ziel mehr. | – | bleibt (so gewollt: gelöscht ist gelöscht) |
| 2B-5 | mittel | Zwei eigene Konten an einem öffentlichen Tisch können sich Siege zuschieben und damit RP verdienen. | RP zählen gewonnene Hände, nicht wer dagegen sitzt. | Vorschlag in den offenen Fragen. | Frage |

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
| 2C-8 | mittel | Wer annimmt, konnte über die Höchstzahl von 100 Freunden kommen. | Geprüft wurde nur beim Fragen. | Auch beim Annehmen, mit dem Satz „Mehr passen gerade nicht“. | behoben, Test „are not more than fit on a list“ |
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

### F. Handy und Tablet

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2F-1 | mittel | D-29: Tablet hochkant, der Tisch füllte nur 56 % der Breite, Stühle und Schrift blieben auf Handygröße. | Nicht die Höhe, wie Runde 1 schrieb, sondern eine feste Obergrenze von 460 Pixeln (`MobilePortraitTable.tsx`). | Obergrenze weg; die Schrift am Tisch wächst mit. Jetzt 75 % bei 768 x 1024 und 82 % bei 820 x 1180. Mehr lässt die Höhe nicht zu. Am Handy ändert sich nichts. | behoben, acht Prüfungen in beiden Größen |
| 2F-2 | niedrig | Zeilen der Rangliste am Handy waren 43 statt 44 Pixel antippbar. | Die Haarlinie ging von den 44 ab. | 45 mit Linie. | behoben, `overlays.mjs` |
| 2F-3 | mittel | Die Prüfung `challenges-local.mjs` brach nach zwei Punkten ab, seit es Freunde gibt. | Sie verstand die Antwort „pong“ nicht. | Versteht sie. | behoben |

### L. Sicherheit und Betrieb

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| 2L-1 | mittel | Der Sicherheitskopf erlaubte Verbindungen zu jedem fremden WebSocket-Server (`connect-src 'self' wss:`). | Zu weit gefasst. | Nur noch die eigene Adresse. Eine eigene Domain muss dort eingetragen werden. | behoben, `public/_headers` |
