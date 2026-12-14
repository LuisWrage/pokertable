# ECONOMY & PROGRESSION ROADMAP — Phase 2 (Club-Coins & Competitive Salons)

> **WICHTIG FÜR CLAUDE CODE:**
> Dieses Dokument beschreibt **Phase 2** (nach dem spielbaren Casual-MVP).
> **Implementiere in Build 1 KEINE Datenbank, KEINEN Login, KEINEN Shop und KEIN Coin-Wallet!**
> Nutze in Build 1 lediglich die vorbereiteten Schnittstellen (`RoomConfig.mode = 'casual'`, `src/engine/economyHooks.ts` und `CompletedHandRecord`), damit Phase 2 später nahtlos andocken kann, ohne die Poker-Engine oder den Server umzuschreiben.

---

## 1. Kernprinzip: Zwei Modi ohne Pay-to-Win

1. **Casual-Modus (Build 1 — immer verfügbar):**
   - Temporäre Tisch-Chips, frei wählbare Blinds, unbegrenzte Host-Rebuys, null Risiko.
   - Ideal für lockere Runden, neue Freunde oder gemischte Bankrolls.
2. **Competitive-Modus (Phase 2 — persistente Club-Coins):**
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

## 5. Technischer Migrationspfad von Build 1 → Phase 2

1. **Auth & Persistenz:** Bestehende `playerId` an Supabase Auth (Magic Link / Discord / Google) + Postgres-Ledger (`wallets`, `wallet_transactions`, `hand_histories`, `unlocked_cosmetics`) binden.
2. **Adapter-Tausch:** Im PartyKit-Room `createCasualEconomyAdapter()` für `mode === 'competitive'` durch `createCompetitiveWalletAdapter()` ersetzen — ruft atomare Server-Transaktionen bei `onPlayerBuyIn`, `onPlayerCashOut` und `onHandCompleted` auf.
3. **UI-Erweiterung:** Lobby bekommt Modus-Umschalter (*Casual* vs. *Competitive Salon*), Bankroll-Anzeige, Daily-Check-In-Button, GTO-Spot-Widget und Prestige-Shop.
