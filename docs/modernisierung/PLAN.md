# Plan und Stand der Modernisierung

Auftrag: `AUFTRAG.md` (von luis, gilt vor allem anderen). Bestand: `BESTAND.md`. Branch: `ui-modernisierung`. Er enthält PR 107 (iPhone-App) bis Commit 3342f69; PR 107 ist noch nicht gemergt.
Wer hier weitermacht: diese Datei lesen, dann bei der ersten Phase ohne Haken anfangen. Drei Halte: Entwurf wählen, iPhone-Pilot, vor dem Web. Kein Merge, Deploy oder TestFlight ohne Ja von luis.

## Stand
- [x] Phase 0, Ausgangslage (2026-12-29): alles grün, Safe Areas in der Galerie, Vorher-Bilder, Tempo gemessen.
- [x] Phase 1, Bestandsaufnahme (2026-12-29).
- [x] Phase 2: drei Entwürfe in `preview/modernisierung/`. **Halt 1**: luis hat am 2026-12-29 **B, „Klare Ebenen“**, gewählt.
- [x] Phase 3, Fundament wertgleich (2026-12-29): Abstände, Schrift, Schatten und Zeiten lesen Tokens, der Token-Test hält das fest. 237 Bilder verglichen, übrig sind nur Uhr, Atmen, Tagesrangliste und Bilder mitten in einer Bewegung.
- [ ] Phase 4, Pilot (läuft, Vertrag und Umfang in `PILOT.md`): (Casual-Lobby mit „Tisch erstellen“, eigener Zug hochkant), dann **Halt 2**.
- [ ] Phase 5, iPhone ausrollen.
- [ ] Phase 6, Abnahme iPhone, dann **Halt 3**.
- [ ] Phase 7, Web abstimmen.
- [ ] Phase 8, Festhalten (Lock, Agentendateien, Archiv).

## Entscheidungen
- Basis ist PR 107, weil dort derselbe Bereich schon verfeinert wurde.
- Drei Haltungen: A frischt auf, B ordnet mit klaren Ebenen, C ist die mutige: helles Washi-Papier als Bedienfläche.
- Übergangswerte: wertgleich umstellen heißt, Ausreißer bekommen erst ein Token mit ihrem Wert, der gewählte Entwurf löst sie auf.
- Token-Namen sind Stufen, keine Pixelzahlen, damit ein neuer Wert den Namen nicht falsch macht.
- Kein React Compiler.
- Zu Entwurf B: dort rückt der Tisch beim offenen Raise-Feld 8px nach oben. Die Tischgeometrie ist gesperrt, im Pilot muss das Feld also ohne diesen Versatz passen.

- Phase 3 lief als Umstellung per Skript statt durch drei Agenten: bei rund 1.000 Stellen ist gleich nur beweisbar, wenn jede Angabe aufgelöst und einzeln verglichen wird.
- `--space-odd-*` sind Übergangswerte zwischen den Stufen. Der Pilot und das Ausrollen lösen sie auf, danach verschwinden sie.
- Achtung bei Token-Namen: `portraitTable.css` setzt die Schriftstufen am Tisch neu (mal `--type`). Wer eine Stufe umbenennt, muss dort mit. Der Test prüft es.
- Zeiten für framer-motion stehen in `src/config/motion.ts` und müssen zu `design-tokens.css` passen (Test).

## Werkzeuge
- Vergleich zweier Bilderläufe: `node scripts/qa/pixel-diff.mjs <vorher> <nachher> [Prozent]`.
- Bilder: `node scripts/qa/serve.mjs` (Build ohne Server), dann `QA_BASE=http://localhost:4173 QA_LANES=5 node scripts/qa/gallery.mjs <Größen> <Szenen> <Ordner> read`.
- iPhone-Größen haben in der Galerie von selbst Notch und Home-Balken; für andere Prüfungen `QA_SAFE=iphone`.
- Test auf dem iPhone von luis: Projekt-Memory `ios-mac-install.md`.
