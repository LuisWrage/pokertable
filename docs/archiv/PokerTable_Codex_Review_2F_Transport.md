# PokerTable · Schritt 2F · Outbox-Transport · Übergabe an Codex zum unabhängigen Review

17.12.2026 · Claude · Branch `claude/project-thread-ph8n68` ab `main` bei `d9c4b3c` (live seit 16:05 Berlin, Version c11dcbae).
Nur lokal gebaut und getestet. **Kein** Deployment, keine Live-Migration, kein produktiver D1-Zugriff, keine neue Cloudflare-Ressource. Elo und Rake bleiben deaktiviert.

## 1. Luis' Entscheidungen (17.12., 15:57)

1. Outbox-Transport als langfristige Lösung. Unbestätigte Abrechnungen werden nie gelöscht. Die 10.000er-Grenze bleibt als Sicherheitsmechanismus.
2. Idempotent, Schutz vor Doppelbuchungen, automatische Wiederholungen, Backoff, Fehlerprotokoll, Wiederherstellung nach Verbindungsabbrüchen.
3. Rake-Migration auf Abwärtskompatibilität und Datenverlust mit Bestandsdaten lokal prüfen. Rake bleibt aus.
4. Lange Datenbankausfälle, doppelte Ereignisse, Serverneustarts, volle Outbox und nachträgliche Synchronisation testen. Chip-Erhaltung garantiert.
5. Diese Übergabe: Architektur, Testergebnisse, Betriebskosten, offene Risiken.

## 2. Architektur

```
Hand fertig ─► settleHand (Raum-SQLite, EINE Transaktion)
               room_settlements + settlement_outbox(payload, digest, context)
            └► onSettled ─► wakeTransport(): DO-Alarm in 250 ms (nie später als ein schon gesetzter)
Raum-DO startet (Neustart/Eviction) ─► wakeTransport()   ← Wiederanlauf ohne neue Hand

Alarm ─► runTransport
          drain: bis 50 fällige Events, je Instanz strikt nach seq
            └► ledgerSender ─► ingestHand (D1, EIN atomarer Batch)
                 Registrierung (Instanz, Spieler, Besuche)  ┐ alle Statements
                 hands + results + awards + exits          ┘ durch natürliche Schlüssel geschützt
          recordOutcome (Raum-SQLite)
            applied / duplicate → bestätigt
            error   → Backoff 1 s, 2 s, 4 s … max. 5 min, last_error + last_attempt_ms, Logzeile
            review  → Instanz angehalten (outbox_halts), Logzeile, Operator nötig
            gap     → ab fehlender seq erneut senden, sonst anhalten
          pruneDelivered (bestätigt + älter als 7 Tage, max. 128)
          pruneForCapacity (nur bei voller Outbox: älteste BESTÄTIGTE Zeilen)
          outboxDrained() → hebt nur einen 'outbox_full'-Halt auf
          nächster Alarm: +250 ms solange fällig, sonst nächster Retry, sonst nächste Bereinigung
```

**Garantien und woher sie kommen**

| Anforderung | Mechanismus |
|---|---|
| Keine Doppelbuchung | Ledger-Seite: `hands.event_id` PK, `UNIQUE(instance_id, seq)`, `UNIQUE(instance_id, hand_id)`, Digest-Vergleich. Folgestatements nur `WHERE EXISTS hands mit DIESEM Digest AND NOT EXISTS eigene Zeilen`. Transport ist bewusst at-least-once. |
| Idempotenz | Gleiches Event + gleicher Digest → `duplicate` → bestätigt, nichts geschrieben. Registrierung per `INSERT … WHERE NOT EXISTS`. |
| Keine Teilbuchung | D1-Batch ist atomar; Raumseite nutzt `transactionSync`. |
| Reihenfolge | Je Instanz wird nur die niedrigste unbestätigte seq angeboten; Ledger-Guard `max(seq) = seq − 1`. |
| Verbindungsabbruch nach Commit | Nächster Versuch → `duplicate` → bestätigt (Test „lost acknowledgement“). |
| Keine Löschung unbestätigter Zeilen | Beide Prune-Pfade filtern `delivered_ms IS NOT NULL` und keine angehaltene Instanz. |
| Chip-Erhaltung | Raumseite `validateHand` vor dem Schreiben; Ledger erneut `validateEvent`; neue Sicht `hand_conservation` (`in_pot = paid + rake`, `net = −rake`). |
| Fehlerprotokoll | `last_error` und `last_attempt_ms` je Zeile, `outboxStatus()` für Betrieb, JSON-Logzeile `evt: outbox_delivery` ohne Payload. |

**Warum ein Registrierungs-Kontext:** Das Ledger-Schema verlangt Instanz, Spieler und Besuch per Fremdschlüssel. Das Event trägt sie nicht, und eine Event-Änderung hätte alle Digests verändert. Der Raum friert deshalb `context` (Instanz, Spielerart und Name, Besuch mit Sitz und Beginn) neben dem Event ein. Er ist nicht Teil des Digests. Zeilen ohne Kontext (gesettelt vor 2F, also ab heutigem Deploy) bekommen einen aus dem Event abgeleiteten Kontext (`ledgerContext`).

**Besuche ohne Austritt:** Der Raum meldet Austritte nur für Spieler, die an einer Hand teilnahmen. Wer zwischen Händen geht, bliebe im Ledger offen und würde den Sitz (`one_occupant`) blockieren. Ein neuer Besuch auf demselben Sitz oder desselben Spielers schließt daher den alten offenen Besuch dieser Instanz (`exited_ms = max(joined_ms, Handbeginn)`, `end_chips` bleibt leer).

## 3. Geänderte und neue Dateien

| Datei | Inhalt |
|---|---|
| `migrations/room/0004_transport.sql` (+ eingebettete Kopie) | additiv: `context`, `last_error`, `last_attempt_ms` in `settlement_outbox` |
| `migrations/global/0004_ledger_transport.sql` | additiv: `hands.rake` (Default 0), Sicht `hand_conservation` |
| `party/persistence/context.ts` | Kontexttyp, Ableitung für Altzeilen, robustes Parsen |
| `party/persistence/transport.ts` | `ledgerSender` (Log), `runTransport` (Alarmlauf), `pruneForCapacity` |
| `party/persistence/outbox.ts` | Kontext speichern und ausliefern, Fehlertext, `outboxStatus` |
| `party/persistence/ingest.ts` | `registrationStatements`, Rake in `hands`, Batch = Registrierung + Hand |
| `party/pokerTable.ts` | Kontext beim Settlement (Art, Sitz, Besuchsbeginn), `onSettled`, `outboxDrained`, Kapazitätsbereinigung vor Blinds |
| `party/pokerRoom.ts`, `worker/index.ts` | Weckruf nach jeder Hand und beim DO-Start, Alarm mit `runTransport`. **Nur aktiv mit `LEDGER_DB`-Binding.** |
| `wrangler.ledger-local.jsonc` | nur lokal: D1-Simulation `LEDGER_DB`, `migrations_dir` |
| `scripts/qa/ledger-play.mjs` | spielt N Competitive-Hände per WebSocket gegen lokale Sims |
| `tests/outboxTransport.test.ts`, `tests/support/competitiveHarness.ts` | 13 neue Tests (Abschnitt 4) |

Ohne `LEDGER_DB` verhält sich Produktion wie heute: Räume schreiben in die Outbox, es wird nichts gesendet. Einziger Unterschied nach einem Deploy: die additive Raum-Migration 0004.

## 4. Testergebnisse (Linux-Container, Node 22)

| Befehl | Exit | Befund |
|---|---:|---|
| `npx tsc --noEmit` / `-p worker/tsconfig.json` | 0 / 0 | |
| `npx vitest run` | 0 | 852 bestanden, 2 optionale Simulationen übersprungen, 55 Dateien |
| `npm run build` | 0 | bekannte 500-kB-Warnung |
| `python3 scripts/qa/schema.py` | 0 | 5 Tests (positionale INSERTs auf Spaltenlisten umgestellt) |

Neue Tests in `tests/outboxTransport.test.ts` (echter Competitive-Raum, echte Migrationen, D1-Ersatz mit atomaren Batches, Ausfall- und Abbruchinjektion):

1. 40 Hände: jede genau einmal im Ledger, Instanz/Spieler/Besuche registriert, Erhaltung je Hand, Endstacks Raum = Ledger.
2. **Sechs Stunden D1-Ausfall:** Tisch spielt weiter, Backoff gedeckelt (≤ 72 + Anlauf Versuche), `last_error` gesetzt, Logs ohne Payload, danach vollständige Nachsynchronisation in Reihenfolge.
3. **Verlorene Bestätigung nach Commit und zwei parallele Läufe:** keine Doppelbuchung.
4. **Neustart:** neues Raumobjekt auf demselben Speicher, seq läuft weiter, Rückstand wird geliefert, neue Besuche registriert.
5. **Volle Outbox:** Halt vor den Blinds, unbestätigte Zeilen bleiben vollständig, nach Bestätigung Platz und automatisches Weiterspielen.
6. **Chaos:** 150 Hände mit zufälligen Ausfällen (20 %), Batch-Abbrüchen vor Commit (15 %) und verlorenen Bestätigungen (10 %) → ein konsistentes Ledger, keine Halts.
7. `storage_error`-Halt wird vom Transport nie aufgehoben.
8. Abweichender Inhalt für eine gespeicherte Hand → `review`-Halt, genau eine Logzeile, kein weiterer Alarm.
9. Rake ≠ 0 (nur Test-Adapter) landet im Ledger und bleibt erhalten.
10. **Bestandsdaten Raum:** 2C/2D-Raum (0001 + 0002) → 0003 + 0004: Payload-Bytes, Digests, seq, Settlements unverändert, `rake = 0`, `context = NULL`; Replay einer Althand bleibt `created: false` mit altem Digest; offene Altzeilen werden geliefert.
11. Altzeilen in leeres Ledger: Instanz, Spieler, Besuche aus dem Event abgeleitet.
12. **Bestandsdaten Ledger:** globale 0004 auf ein Ledger mit Händen: `rake = 0`, Sicht deckt Altzeilen ab.
13. Direkter Ingest ohne Kontext behält den alten Vertrag (unbekannter Besuch → `review`).

**Lokaler End-to-End-Lauf mit echten Bestandsdaten (Wrangler, Miniflare-SQLite, lokale D1):**

| Schritt | Ergebnis |
|---|---|
| A: exakter Live-Stand `d9c4b3c` mit `--persist-to`, `ledger-play.mjs COMP-BASALT-LEDGR1 6` | Exit 0, 6 Hände; Raum-DB: Migrationen 0001–0003, 6 Settlements, 6 unbestätigte Outbox-Zeilen |
| `wrangler d1 migrations apply LEDGER_DB --local` | 0001–0004 angewendet |
| B: 2F-Code, gleicher Persistenzordner, nur ein GET auf den Raum | DO wacht auf, migriert 0004, liefert die 6 Altzeilen ohne neue Hand: Ledger 6 Hände, 0 Erhaltungsfehler |
| B: `ledger-play.mjs … 4`, danach harter Abbruch von workerd | Exit 0; Raum 10 Settlements, 0 unbestätigt; Ledger 10 Hände, seq 1–10, 0 Erhaltungsfehler, Rake 0 |
| Vergleich Raum-DB vorher/nachher | 6 Alt-Outbox-Zeilen (event_id, payload, seq) und Settlements byte-gleich, Kontext der Altzeilen NULL, 4 neue Zeilen mit Kontext |

Einziger ausgehender Versuch: Wrangler-Versionsprüfung zu `workers.cloudflare.com`, vom Proxy abgewiesen, `WRANGLER_SEND_METRICS=false`.

## 5. Geschätzte Betriebskosten

Preise laut Cloudflare-Dokumentation (Stand der Suche 17.12.2026, vor Aktivierung erneut prüfen): Workers Paid 5 $/Monat. D1: 25 Mrd. gelesene Zeilen und 50 Mio. geschriebene Zeilen pro Monat inklusive, danach 0,001 $ bzw. 1,00 $ je Mio., 5 GB Speicher inklusive, danach 0,75 $/GB-Monat. SQLite-DOs: gleiche Zeilenpreise wie D1, jedes `setAlarm()` zählt als geschriebene Zeile, Requests 0,15 $ je Mio., Dauer 12,50 $ je Mio. GB-s.

Schätzung je Hand (6 Spieler, geschätzt, nicht gemessen; D1 zählt Indexeinträge als geschriebene Zeilen):

| Posten | je Hand |
|---|---|
| D1 geschriebene Zeilen | ca. 25–35 (hands mit 5 Indizes, 6 results mit 2 Indizes, Awards; Registrierung anteilig) |
| D1 gelesene Zeilen | ca. 20–40 (vernachlässigbar) |
| DO geschriebene Zeilen zusätzlich | ca. 3–4 (`setAlarm`, Bestätigung, spätere Bereinigung) |
| DO-Requests / Dauer | ca. 1 Alarm, ca. 0,006 GB-s |
| D1-Speicher | ca. 1–1,5 KB |

| Last | Hände/Monat | D1-Zeilen geschrieben | Mehrkosten ggü. heute |
|---|---:|---:|---|
| heute (wenige Tische) | < 100.000 | < 3,5 Mio. | 0 $ (im Kontingent) |
| 10 Tische Dauerbetrieb | ca. 430.000 | ca. 15 Mio. | 0 $ |
| 50 Tische Dauerbetrieb | ca. 2,2 Mio. | ca. 65–75 Mio. | ca. 15–30 $/Monat Zeilen + ca. 3 GB Speicher pro Monat (ab Monat 2 über 5 GB: 0,75 $/GB) |

Bis etwa 1,4 Mio. Hände pro Monat bleibt der Transport im Kontingent von Workers Paid.

## 6. Offene Risiken und Punkte für dein Review

1. **Altzeilen ohne Kontext** (zwischen heutigem Deploy und 2F-Deploy gesettelt): Sims werden im Practice-Pool als `human` registriert, Sitze aus der Ergebnisreihenfolge geschätzt. Keine Chip-Wirkung, aber Statistik ungenau. Lokal sichtbar: 5 „human“ statt 2.
2. **`name_key = 'id:<playerId>'`**: Gastnamen sind nicht eindeutig, die Namensreservierung der Accounts (Phase 2) muss das ersetzen.
3. **Besuchsschluss per Inferenz**: Austrittszeit wird auf den nächsten Handbeginn gesetzt, `end_chips` bleibt leer. Sauberer wäre ein eigenes Austritts-Event des Raums.
4. **Pool-Wechsel einer Instanz** (Hand vor `attachMatchmaker` als `practice`, später `ranked`) würde per FK `review` auslösen. Im heutigen Ablauf nicht beobachtet, nicht ausgeschlossen.
5. **`outboxDrained()`** läuft im Alarm außerhalb der Task-Queue des Tischs. Synchron, handelt nur ohne laufende Hand; bitte prüfen.
6. **Betrieb:** `resumeInstance` und `outboxStatus` haben noch keinen Endpunkt. Logs nur über `console.error`; für Workers Logs `observability` in `wrangler.jsonc` aktivieren (Teil des Deploys).
7. **`pruneForCapacity`** löscht bestätigte Zeilen vor Ablauf der 7 Tage, wenn die Outbox voll ist. Eine spätere `gap`-Anfrage (Ledger aus Backup) kann dann nicht mehr bedient werden → Halt. Gegenmittel: D1 Time Travel statt Raum-Kopie.
8. **D1 ist ein Single-Writer.** Bei ca. 1 Batch/s unkritisch. Bei Wachstum auf Hunderte Tische messen.
9. **Fold-Sieg-Rake** (aus der 2E-Prüfung) ist unverändert. Rake bleibt aus.
10. Elo: `ratingEffectStatements` bleibt ungenutzt.

## 7. Was ein Deploy später bräuchte (nicht freigegeben)

1. `wrangler d1 create pokertable-ledger` (neue Ressource), `database_id` und `migrations_dir: migrations/global` in `wrangler.jsonc`, Binding `LEDGER_DB`.
2. `wrangler d1 migrations apply LEDGER_DB --remote` (0001–0004, leere Datenbank).
3. Deploy: Raum-Migration 0004 läuft beim Aufwachen jedes Competitive-Raums (Live-Migration), danach liefert jeder Raum seinen Rückstand nach.
4. Danach prüfen: `SELECT count(*) FROM hand_conservation WHERE in_pot <> paid + rake OR net <> -rake` = 0, Logs ohne `outbox_delivery`-Fehler.

## 8. Startprompt-Vorschlag für Codex

> Repository LuisWrage/pokertable. Arbeite ab claude/project-thread-ph8n68 (2F, Basis main d9c4b3c). Lies vollständig docs/PokerTable_Codex_Review_2F_Transport.md. Führe ein unabhängiges Review des Outbox-Transports durch: Idempotenz, Doppelbuchungen, Atomarität, Reihenfolge, Backoff, Wiederanlauf, volle Outbox, Altzeilen ohne Kontext, Migrationen 0004 (Raum und global), Chip-Erhaltung. Wiederhole alle Tests aus Abschnitt 4 einschließlich des lokalen Wrangler-Laufs mit Bestandsdaten und ergänze eigene Gegenproben. Bewerte die Risiken aus Abschnitt 6. Kein Merge, Deployment, keine D1-Erstellung, Live-Migration oder neuen Cloudflare-Ressourcen. Elo und Rake bleiben deaktiviert. Dokumentiere echte Exit-Codes für Claude.
