# Coins, Saisons und Belohnungen: der Plan

Diese Seite beschreibt, was noch **nicht** gebaut ist. Entschieden ist davon nichts endgültig; Geld, Konten und das
Löschen von Daten entscheidet immer luis.

| Teil des Plans | Stand Dezember 2026 |
| :--- | :--- |
| Anmeldung mit Google und Discord | gebaut (`worker/accounts.ts`) |
| Datenbank mit jeder Hand der Competitive-Tische | gebaut (`party/persistence/`, `migrations/global/`) |
| Competitive mit vier Stufen und Rangpunkten | gebaut, mit eigenen Namen und Zahlen (`shared/competitive/tiers.ts`); Rangpunkte liegen im Konto (`worker/seasonBook.ts`), das Guthaben noch im Browser des Spielers |
| Atelier mit Karten, Chips, Hockern und Gewinn-Effekten | gebaut, ohne Bezahlung |
| Challenges für Tag, Woche und Saison, die Rangpunkte bringen | gebaut (`src/challenges/`) |
| Coins, tägliche Belohnung, Club-Pot, Rake | nicht gebaut |

Die Rechenhilfen dafür liegen schon bereit und werden getestet: `shared/engine/economyHooks.ts`, `shared/types/economy.ts`,
`src/config/stake-tiers.json`. Die Salon-Namen unten stammen aus der Zeit vor dem Look „Kyoto Indigo“.

---

## 1. Kernprinzip: Zwei Modi ohne Pay-to-Win

1. **Casual-Modus (immer verfügbar):**
   - Temporäre Tisch-Chips, frei wählbare Blinds, unbegrenzte Host-Rebuys, null Risiko.
   - Ideal für lockere Runden, neue Freunde oder gemischte Bankrolls.
2. **Competitive-Modus mit Club-Coins:**
   - Spieler setzen ihre eigene, serverseitig gespeicherte **Club-Coin-Bankroll** ein.
   - Feste Stakes-Tiers mit echten Buy-Ins erzeugen echte Fallhöhe und verhindern All-In-Bingo.
   - **Keine Kauf-Coins / kein Echtgeld / keine direkten Coin-Schenkungen** zwischen Accounts (Anti-Multi-Account-Schutz).

---

## 2. Stakes-Leiter (`src/config/stake-tiers.json`)

Um echtes Bankroll-Management zu fördern und Busts in einer einzigen Hand zu verhindern, liegt die Freischalt-Schwelle jeweils bei ~2,5× Buy-In (100 BB):

| Tier | Salon | Blinds | Buy-In (100 BB) | Freischalt-Bankroll | Visuelles Prestige |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Hinterzimmer | 5 / 10 | 1.000 | 0 (immer offen) | Standard-Salon |
| 2 | Grüner Salon | 25 / 50 | 5.000 | 12.000 | Exklusive Kartenrücken |
| 3 | Walnuss-Lounge | 100 / 200 | 20.000 | 50.000 | Messing-Plakette am Hocker |
| 4 | Monte-Carlo-Suite | 500 / 1.000 | 100.000 | 250.000 | Eigene Tisch-Optik & Profil-Titel |
| 5 | High-Roller-Tresor | 2.500 / 5.000 | 500.000 | 1.250.000 | Saison-Krone im Profil |

**Freundesgruppen-Schutz:** Hat ein Freund weniger Coins als der Rest, kann die Gruppe jederzeit gemeinsam ein Tier tiefer oder im Casual-Modus spielen, ohne das Prestige höherer Salons zu verwässern.

---

## 3. Coin-Quellen (Fair & Skill-orientiert)

1. **Pot-Gewinne (Hauptmotor):** Coins wandern an Competitive-Tischen direkt zwischen Spielern.
2. **Tägliche Versorgung & Bankrott-Fangnetz:**
   - **Daily Check-In:** +300 Coins/Tag, 7-Tage-Streak-Bonus (+1.500 Coins an Tag 7).
   - **Haus-Refill (`calculateHouseRefillAmount`):** Fällt das Konto unter 1.000 Coins, kann alle 12 Stunden kostenlos auf genau 1.000 Coins aufgefüllt werden. Reiche Accounts erhalten keine Inflation; niemand ist je ausgesperrt.
3. **GTO- & Spielweisen-Belohnungen (Anti-Sabotage-Design):**
   - *Regel:* Niemals schlechte Spielzüge belohnen (keine „Gewinne mit 7-2“-Quests).
   - **Session-Fundamental-Boni (gedeckelt/Tag, erst ab ≥ 25 Händen & ≥ 3 Spielern):** Automatisch aus `CompletedHandRecord[]` berechnet — z. B. *Disziplin* (gesunde VPIP-Quote), *Thin Value* (gecallte River-Value-Bet gewinnt), *Sauberer Bluff* (Postflop-Pot per Fold-Equity).
   - **GTO-Spot des Tages (Lobby-Mini-Game):** 1–3 kuratierte Poker-Situationen während man auf Freunde wartet (+250 Coins bei optimaler Entscheidung). Nicht durch Absprachen am Tisch manipulierbar.

---

## 4. Anti-Inflation (Sinks) & Langzeitmotivation

1. **Club-Jackpot-Rake („No Flop, No Drop“):** 2,5 % ab dem Flop (gedeckelt bei 2 BB, implementiert in `calculateNoFlopNoDropRake`) fließen in einen sichtbaren **Wöchentlichen Club-Pot**, der sonntags an das Wochen-Leaderboard oder als Preispool für ein Freundes-Turnier ausgeschüttet wird.
2. **Kosmetischer Prestige-Shop (null Spielvorteil):** Filz-Themes (Burgunder, Mitternachtsblau, Obsidian-Gold), Kartenrücken, Hocker-Bezüge, animierte Premium-Sticker.
3. **3-Monats-Saisons:** Dauerhafte Profil-Medaillen/Titel am Saisonende + sanfte Bankroll-Kompression für die neue Saison, damit neue Freunde aufschließen können (alle Cosmetics bleiben permanent).

---

## 5. Was dafür noch fehlt

1. **Guthaben auf den Server:** Coins dürfen nicht mehr im Browser liegen, sonst kann sie jeder ändern. Der Tisch kennt
   das Konto eines Spielers schon (`TableAccount`), die Rangpunkte gehen diesen Weg bereits.
2. **Zweiter Adapter:** `createCasualEconomyAdapter()` bekommt ein Gegenstück, das Buy-in, Auszahlung und Rake in der
   Datenbank bucht. Tisch und Pokerregeln bleiben, wie sie sind.
3. **Oberfläche:** tägliche Belohnung und Club-Pot in der Lobby.
