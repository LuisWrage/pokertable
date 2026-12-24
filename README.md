# Poker Club

Texas Hold'em im Browser für 2 bis 9 Plätze: Tisch erstellen, Link verschicken, spielen. Dazu öffentliche Tische, ein
Competitive-Modus mit Rangpunkten und ein Atelier für das Aussehen von Karten, Chips und Hockern.

Live: https://pokertable.pokertable.workers.dev

## Auf dem eigenen Computer starten

Einmalig [Node.js](https://nodejs.org) (Version 22 oder neuer) installieren und in diesem Ordner ausführen:

```bash
npm install
npx playwright install chromium   # nur für die Browser-Prüfungen
```

Danach startet ein Befehl die ganze Seite:

```bash
npm run dev
```

Dann http://localhost:5173 öffnen. Mit Strg+C wird alles beendet. Alles bleibt auf dem eigenen Computer: Die echte
Seite und ihre Datenbank werden nicht berührt, und statt Google und Discord antwortet ein Platzhalter.

Mehrere Spieler ausprobieren: den Tisch-Link in einem privaten Fenster oder einem anderen Browser öffnen. Zwei Tabs im
selben Fenster sind derselbe Spieler.

## Befehle

| Befehl | Was passiert |
| :--- | :--- |
| `npm run dev` | Die Seite auf diesem Computer starten |
| `npm run check` | Alles prüfen: Typen, Code-Regeln, Tests, fertige Seite, die wichtigsten Wege im echten Browser (fünf bis sechs Minuten) |
| `npm run check -- --all` | Dasselbe mit allen Browser-Prüfungen |
| `npm test` | Nur die Tests |
| `npm run build` | Die fertige Seite nach `dist/` bauen |
| `npm run deploy` | **Online stellen.** Beendet laufende Hände, siehe `docs/ARCHITEKTUR.md` |

GitHub führt `npm run check` nach jedem Hochladen selbst aus (`.github/workflows/check.yml`).

## Wo was liegt

| Ordner | Inhalt |
| :--- | :--- |
| `src/` | Alles, was im Browser läuft: Seiten, Tisch, Gestaltung, Sound |
| `shared/` | Was Browser und Server gemeinsam benutzen: die Pokerregeln (`engine/`), Nachrichten, Ausrüstung, Ligen, Challenges |
| `party/` | Ein Tisch auf dem Server: Ablauf der Hand, Bots, Protokoll |
| `worker/` | Der Eingang des Servers bei Cloudflare: Adressen, Tischsuche, Anmeldung |
| `migrations/` | Aufbau der Datenbank |
| `public/` | Bilder, Karten, Töne, Datenschutzseite |
| `tests/` | Tests für Regeln, Server und Anzeige-Logik |
| `scripts/` | Werkzeuge; in `scripts/qa/` die Prüfungen im echten Browser |
| `docs/` | Dokumentation |

## Weiterlesen

- [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md): wie alles zusammenhängt, in einfacher Sprache
- [docs/audit/AUDIT.md](docs/audit/AUDIT.md): erste große Prüfung und die eine Liste offener Fragen
- [docs/audit/AUDIT-2.md](docs/audit/AUDIT-2.md): zweite große Prüfung
- [docs/ACCOUNTS_SETUP.md](docs/ACCOUNTS_SETUP.md): Anmeldung mit Google und Discord einrichten
- [docs/ECONOMY_ROADMAP.md](docs/ECONOMY_ROADMAP.md): Pläne für Coins und Saisons
- [docs/archiv/](docs/archiv/README.md): alte Anleitungen und Übergaben, nur zum Nachschlagen
