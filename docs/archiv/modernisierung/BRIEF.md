# Gemeinsamer Rahmen der drei Entwürfe

Technik: jede Datei `entwurf-<a|b|c>.html` liegt in `preview/modernisierung/`, ist für sich vollständig (eigenes `<style>`, eigenes kleines `<script>` nur für Bewegung) und
lädt am Ende des Body `buehne/buehne.js` und danach `buehne/geruest.js`. Das Gerüst (lies es) legt Boden, echten Tisch und die Texte auf dem Tisch hinter
die vier `<template id="lobby|create|table|summary">`. Nach dem Aufbau feuert es das Ereignis `screen` auf `document` (`detail.name`, `detail.screen`); erst dort Listener setzen.
Texte auf dem Tisch: `.t-name .t-stack .t-state .t-bet .t-pot .t-blinds`, dazu `.is-fold` und `.is-hero`. Ort und Größe sind gesetzt (inline), du darfst Schrift, Gewicht, Farbe,
bei `.t-bet`, `.t-pot`, `.t-blinds` auch Größe und Grund ändern (dafür ist `!important` in dieser Vorschau erlaubt, sonst nicht). Namen und Stacks auf den Hockern bleiben so groß.
Schriften: `buehne/dm-sans-latin-opsz-normal.woff2` (variabel: wght 100 bis 1000, opsz 9 bis 40), `buehne/ibm-plex-mono-latin-500-normal.woff2`, `-600-`. Keine andere Schrift, nichts aus dem Netz.
Größen: 393x852 (oben 59px Dynamic Island, unten 34px Home-Balken) und 375x667 (oben 20px, unten 0; `.screen.is-small`). Ränder über `--safe-top` und `--safe-bottom`.
Alles in px der 393er Breite. Kein `100vh`, keine Medienabfrage auf die Fenstergröße, der Bildschirm ist `.screen`.

Fest: Tisch, Hocker, Karten, Chips, Logo, Wörter, die Reihenfolge und Aufteilung der Bildschirme, alle Funktionen. Die Bedienung liegt dort, wo sie heute liegt. Nichts kommt dazu, nichts fällt weg.
Verboten: `backdrop-filter`, Glas, Leuchtränder, Verläufe auf Knöpfen, Verlaufstext, Violett, Pillen für jeden Status, Icon im runden Quadrat über Überschriften, Kasten im Kasten im Kasten,
gesperrte Großbuchstaben, neue Sätze, Emojis, Gold/Messing. Es darf nicht nach Baukasten, Dashboard oder KI-Oberfläche aussehen: Nimmt man Tisch und Logo weg, muss man Poker Club noch erkennen.
Ein früherer Umbau wurde von luis mit „sieht aus wie richtiger AI-Slop“ abgelehnt. Weglassen, Größe, Abstand und Material sind die Mittel, nicht Schmuck.
Pflicht: Kontrast 4,5:1 (auch über Stein), Tippziele 44 x 44px, lesbar und ohne Überlappung in beiden Größen, nichts abgeschnitten. Nur `transform` und `opacity` bewegen. Muss auf iOS 16.4 laufen
(kein CSS-Nesting, kein `linear()`, kein `@starting-style`). Jedes tippbare Element antwortet sichtbar auf `:active`.

## Inhalt der vier Bildschirme (Wortlaut genau so)

**lobby** (Vorbild `.claude/qa-screenshots/vorher/lobby-today/393x852.png`)
- Oberste Zeile: Logo (Pik mit Siegel, `../../public/assets/raster/…` suchen: so wie `LobbyTopBar.tsx` es lädt), Freunde-Icon mit grünem Punkt, „5.000 Chips“, „Nora“, „340 RP“, „Konto“.
- Reiter: Casual (gewählt), Competitive, Challenges, Rangliste, Atelier.
- Der Tisch (Gerüst), auf dem Filz „5 / 10“.
- „Heute“: „riverqueen und Sora spielen gerade“ mit „Zuschauen“; „Kenji und Mina sind online“ mit „Einladen“.
- „Eigener Tisch“: „Tisch erstellen“, „Mit Code beitreten“. Satz: „Du schaust erst zu und steigst ein, wann du willst.“ Hauptknopf: „Öffentlicher Runde beitreten“.

**create** (Vorbild `vorher/lobby-create/393x852.png` und `375x667.png`)
- Dieselbe Kopfzeile und Reiter, der kleine Tisch (auf 375x667 fehlt er), Zurück-Pfeil und „Tisch erstellen“.
- Privat „Nur mit Link“ (gewählt) / Öffentlich „Offen für alle“. Beginn: Jetzt (gewählt), Später. Spiel: Offene Runde (gewählt), Turnier. Blinds: 5/10 (gewählt), 10/20, 25/50, 50/100. Plätze: 2, 4, 6 (gewählt), 8, 9.
  Startstack „100 Big Blinds“: Minus, „1.000 Chips“, Plus. Tisch: Indigo (gewählt), Grün, Bordeaux. Weitere Optionen: „25 s Bedenkzeit, ohne Passwort“, klappt auf.
- Hauptknopf „Tisch eröffnen“, immer sichtbar. Die Liste darf darunter scrollen.
- Eine Auswahl antippen: die Marke gleitet zur neuen Stelle (`transform`).

**table** (Vorbild `vorher/table-raise/393x852.png`)
- Kopf: „5 / 10“, Freund-einladen-Icon, „Du bist am Zug“, Rangliste-Icon, Menü-Icon.
- Links vom eigenen Hocker „Paar Siebenen“, rechts das Smiley (Sticker). Eigener Hocker auf 393x852: x 168 bis 225, y 592 bis 649; auf 375x667: x 162 bis 213, y 438 bis 488. Die Bedienung beginnt frühestens 6px darunter.
- Offene Betragswahl: 46 % Pot 55, 62 % Pot 65, 77 % Pot 75, All-In 1.000; Minus, Regler, Plus, Betrag 40, Schließen. Darunter Fold, Call 25, Raise 40. Rot, Blau, Orange bleiben als Bedeutung, der Ton darf sich ändern.
- Der Regler lässt sich ziehen, der Betrag und der Raise-Knopf zählen mit. Reicht der Platz nicht, darf das Gerüst-Element `.raum` samt Texten als Ganzes nach oben geschoben werden (höchstens 14px, der Kopf bleibt frei).

**summary** (Vorbild `vorher/lobby-summary/393x852.png`)
- „Tisch verlassen, Basalt 10/20“, Liga-Zeichen `buehne/rank-silber.svg`, „+18 RP“, „Silber“, „358 RP“, Balken (58 von 500), „Noch 442 RP bis Gold“, drei Zahlen: +880 Netto-Chips, 10.880 Deine Chips, 24/18 Pflicht-Hände, Hauptknopf „Weiter“.

## Karte
Dazu `karte-<a|b|c>.md` in einfachem Deutsch für luis, höchstens 220 Wörter: Name des Entwurfs, was sich ändert, wie es sich anfühlt, welche Regeln des Locks er umstößt (jede mit wörtlichem Zitat), Aufwand und Risiko.
