# Bestandsaufnahme (Phase 1, 2026-12-29, Commit 264c6ab)

Gelesen von sieben Agenten, hier das, was die Umsetzung braucht. Vor dem Ändern am Code prüfen. Pfade ab `src/`, CSS ab `src/styles/`.

## Abweichungen vom Befund im Auftrag
- Haptik: `utils/feel.ts` hat 16 benannte Gefühle an rund 60 Stellen (PR 107). Mehrere geben zwei Schläge; der Auftrag erlaubt einen Impuls pro Ereignis.
- Start (C8): Startbild liegt nativ über der Seite und blendet aus (`firstPicture.ts`, `ClubViewController.swift`). Nur prüfen.
- „Bewegung reduzieren“ ist bei framer-motion **nicht** überall abgedeckt: Drawer, ToastStack, JoinDialog, PasswordGate, ActionConsole, ShowCardsBar fragen nicht danach. Es gibt kein `MotionConfig`.
- Die Saison-Rangliste wird im Browser gerechnet und braucht keinen Ladezustand.
- `landscape` ist kein eigener Baum: `.hud-room` + `TableStage` + `ActionConsole` wie `column` und `desktop`. Nur `portrait` ist getrennt (`.m-room`).
- Gestartet auf echtem iPhone 17 am 2026-12-29 (kostenloses Konto, ohne TestFlight).

## Ausgangswerte
`npm run check` grün (1888 Tests, 37 Browserprüfungen). Vorher-Bilder: `/mnt/project-files/pokertable/modernisierung/vorher/` (alle Szenen, 375x667, 393x852, 440x956, 852x393, 1440x900) und `vorher-bogen/`.
Kontrast unter 4,5:1 schon vorher: `.friend-btn` „Einladen“ in table-invite (852x393: 2,5; 1440x900: 2,7), „Zeigen“ in table-foldwin 852x393 (3,7), table-floppy (gewollt abgedunkelt).
Tempo (`vorher/perf.json`): bei 1x alle Budgets gehalten. 6x gedrosselt, 375x667: Austeilen 42 fps, Sticker 32, Fold 32, All-In 39. 393x852: 26, 33, 36, 38. Erstes JS-Paket 461 KB (150 KB gzip), CSS 275 KB (49 KB gzip).

## Werte
- Abstände, häufig: 8, 12, 10, 4, 6, 16, 14, 2, 20, 24, 40, 48, 32. Ausreißer der Oberfläche: 1, 3, 5, 7, 9, 11, 13, 15, 18, 22, 26, 28, 30, 36. Tischteile lesen `--s`, `cqw`, `--seat-d` und bleiben.
  Keine Abstände, sondern Formeln: lobbyReading (94px Ersatzwert), social (600px), lobbyMenu -0.5/-5px (Regler), challenges -13px (Karten). Negative Ränder heben Tippflächen auf: ans Gegenstück binden.
- Schrift: 13px ist mit 99 Stellen am häufigsten. Feste Größen: actionConsole (9), croupier (14.5 bis 19), evening (22, 26, 28), lobbyReading (26, 32), lobbyMenu (28, 38), social (18), summary (56), Kurzform `font:` in publicCasual. Gewichte 500, 600, 700, vereinzelt 300, 400, 430, 480.
- Schatten der Oberfläche ohne Token: drawers:20/303, cosmetics:195/373, social:352, handStatus:159/192, switch:23/30/43/47/61, lobbyReading:105. Der Rest gehört zu Karten, Chips, Hockern, Stickern.
- Zeiten in TSX (Kurve 0.22,1,0.36,1 an über zehn Stellen ausgeschrieben): StagingBar, TurnBanner, PasswordGate, JoinDialog, ShowCardsBar, LedgerDrawer, ToastStack, ShareHand, ActionConsole, ChallengeNote, Drawer, ChipLeaderboard, TomatoButton, croupier/Note. Tisch bleibt (`config/cardMotion.ts`, `components/table/`, Karten in `mobile/`, `room/tableSwipe.ts`).
- Der Test braucht Ausnahmen je Selektor: portraitTable, handStatus, stickers, cosmetics mischen Tisch und Oberfläche.

## Berührung: ohne sichtbares Gedrückt
Tisch hoch: `.m-pre .m-raise-close .m-hud-blinds .m-tomato-target`. Quer/Desktop: `.kyoto-preset-btn .kyoto-col-more .kyoto-pre-toggle .kyoto-stage-bar-btn .kyoto-hud-toggle .kyoto-hud-invite .kyoto-leaderboard-head`.
Beide: `.kyoto-hand-plate .hud-toast .kyoto-pslider`. Lobby oben: `.lc-nav-item .lc-friends .lc-name .lc-account-link`. Lobby: `.lc-rail-option .lc-step-back .lc-scale-stop .lc-set--fold .lc-recent-row .lc-today button .lc-account-privacy`.
Atelier: `.lc-fach .lc-emote-slot .lc-emote .lc-row-open .lc-set-wear .lc-try-close`. Competitive: `.lc-tier .lc-match-option .lc-text-btn .kc-secondary .kc-popover-btn .kc-orbit`.
Freunde: `.player-name .pw-close .pw-hands a .friend-remove .party-drop`. Blätter: `.kd-close .kd-row-link`. Übrige: `.suit-choice-option .share-hand-btn .played-hand .replay-marks/-picks/-stickers .evening-more button .croupier-tap .croupier-question .croupier-enough`.
Bei „Bewegung reduzieren“ verlieren `.kd-btn` und der Schalter ihr Gedrückt ganz. Tap-Highlight fehlt in `.hud-room` und Portalen: einmal global in `base.css`.
Unter 44px: `.kc-orbit` (15), `.kc-popover-btn` (32), `.hud-toast` (33), `.kyoto-stage-bar-btn` (26x28), `.kyoto-tomato-btn` (26 bis 38), `.invite-window > .friend-btn` quer (36), Startknopf in WaitingNote quer (40), `.lc-scale-track` (40), `.lc-account-link`/`.lc-set-wear` ab 901px quer.

## Eingaben (fehlend)
AdminDrawer Blinds: enterKeyHint, autoComplete, kein Formular. PasswordGate: enterKeyHint go, autoCapitalize none. AmountField: enterKeyHint, 13px. JoinDialog: autoCapitalize words. LobbyTopBar Name: enterKeyHint done, autoCapitalize words, nickname.
TableSetupForm Gastgeber und Passwort: enterKeyHint, autoCapitalize. JoinByCode: inputMode. EveningRoom Name: enterKeyHint, autoCapitalize, kein Formular. `--vv-h` nutzt nur `.hud-modal-scrim`; Blätter, Lobby-Schritte, Abend-Dock messen.

## Kommen, Gehen, Wechsel
- Ohne Gehen: JoinDialog, PasswordGate, ActionConsole, ChallengeNote, ShareHand, Lobby-Leseblatt, Casual-Schritt, Spieler-/Einlade-/Teilen-Fenster, Anprobe, Ergebnis, Abend, Betragszeile.
- Ohne beides: QrWindow, LinkQuestion, CompetitiveExitModal, AfkKickPopover, PresenceOverlay, Hinweis-Toast, „Kopiert“, TimedChoice, Zuschau-Leiste, MobileActionDock, ChipLeaderboard auf/zu, PlayedHands, „Weitere Optionen“, TodayList.
- Vier Blätter (Menü/Abrechnung, Host, Rangliste, seitlich) laufen über `common/Drawer.tsx`: Ziehen dort einmal bauen.
- Doppelmarken statt gleitender Marke: ChoiceRail, LobbyTopBar, Stufenliste, Tischwahl, Sticker-Platz, Atelier-Fach, Kartenfarben. BuyInScale: Griff `left`, Füllung `width` springen. KyotoSwitch gleitet, animiert aber `width`.
- Layout-Eigenschaften bewegt: lobbyCraft:127 (`top`, `width`), :144 (`left`, `top`), switch:63, CompetitiveSummaryModal:178.
- Lobby zu Tisch: `useRoute` tauscht den ganzen Baum. Vorhandenes Muster: `TableSwipe` in App.tsx liegt über den Zweigen. `LobbyStageCanvas` und `LobbyTopBar` bleiben zwischen Lobby-Ansichten stehen.
- Listen: Freunde ohne Fehlerzustand (`socialStore.ts:49`), Challenges ohne Laden und Knopf, Heute verschluckt Fehler, PlayedHands und InviteFriends ohne Laden, Konto ohne Knopf. Vorlage: PlayerWindow. Sofortige Freundschafts-Aktionen: eine Stelle, `act()` in socialStore.

## iOS-Technik, der sichere Weg
- Kommen und Gehen als Tween mit Bézier, Federn nur für Kleines (WebKit rechnet framer-Federn im Hauptthread). Großes (Lobby zu Tisch) als WAAPI/CSS mit fertigem `transform`. 60 Hz annehmen.
- Blatt: `drag="y"`, `dragListener={false}`, `useDragControls`, Start am Kopf (mindestens 44px, `touch-action: none`), innen nur scrollen. `pointercancel` heißt zurückgleiten, nie schließen. Ein `y`-MotionValue für Kommen, Ziehen, Gehen.
- Marken mit berechnetem `transform`, `layoutId` nur bei unbekannter Breite und nie am Tisch. `visualViewport`-Schwelle von 120px nicht senken, `interactive-widget` nicht setzen, Eingaben mindestens 16px.
- Haptik: Gewinn über `notification(Success)`, Zeit über `notification(Warning)`, einmal. React Compiler nicht einführen (neue Abhängigkeit). `will-change` und `filter` auf Vorfahren meiden.

## Web (Stufe 2)
- 91 von 99 Hover-Blöcken stehen nicht unter `(hover: hover)`. Schwacher oder kein Fokus-Ersatz: hud:59, actionConsole:126, drawers:182, lobbyTop:101, evening:110. Cursor fehlt: evening:112.
- `CONSOLE = 376x150` in `utils/tableLayoutMode.ts` muss zur Konsole passen. Kleinere Maße als am Handy: Aktionsknopf 48, Schnellwahl 36, Voraktion 32, Regler 24, Kopf-Icons 34, Drawer-Knöpfe 28 bis 40.
- Kein preload in `index.html`. Boden 391 KB, Tisch 242 KB. Grenzen uneinheitlich: 680, 767, 900, publicCasual 500 statt 520.
