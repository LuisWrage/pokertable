---
paths:
  - "src/components/**"
  - "src/styles/**"
  - "src/App.tsx"
  - "index.html"
---
# How table, lobby and windows behave

How things look (colours, type, spacing, corners, motion of the interface, components) stands in `DESIGN.md`, and only
there. This file keeps where things lie, what they do and in what order: one topic, one valid rule. "luis, date" marks a
decision of luis: only luis changes it. When a new decision replaces an old one, rewrite the rule here instead of adding a
second one. The rules of the former look, with everything that counted until 2026-12-27:
`docs/archiv/regeln/kyoto-visual-lock-stand-2026-12-27.md`.

Judge looks only by screenshots (`scripts/qa/gallery.mjs`), never by reading the source.

## Pictures and words
- Things on the table are pictures, never drawn in CSS: tables, league rims, chips, puck, cards, stickers, Floppy. Their paths live in `shared/config/assets.ts` and `src/config/`. They come from the scripts in `scripts/`, nobody edits them by hand.
- The table skins (luis, 2026-12-24 and 2026-12-26: "Heritage Grün", "Heritage Bordeaux" in light wood) are paintings laid exactly on the shape of the house table, so nothing on the table moves by a pixel. The house table stays blue.
- The text on a stool stands in a fixed proportion to its circle (luis, 2026-12-24: "immer im selben Verhältnis", "nicht den Rand des Kreises berühren"): name, stack and state line are shares of the stool's diameter (`--seat-d`, `seats.css`). On a phone held upright the share stops at 12px, the smallest size of DESIGN.md: on a smaller stool, and while the table steps back for the bet, the stickers or Floppy, the title goes first, then the name of the hand, which stands at the cards anyway, then the stack, the name last. After a fold the word stays and the stack goes (`mobile/stoolWords.ts`). No line touches the rim; a longer name ends with an ellipsis (`scripts/qa/seat-names.mjs`).
- A long value steps its type down (`is-long`), it is never cut.
- Numbers, times and codes are written by `shared/utils/format.ts`. On the table a million and more is short ("1,25 Mio", rounded down); buttons, ranking and Abrechnung show the exact number.
- Poker words stay English (Check, Call, Raise, Fold, All-In, Buy-In, Startstack, Big Blind). Hand names are the German ones (`germanHandLabel`). The pot somebody takes is "Pot N" without a plus; only the net column carries a sign.

## Layouts
- Layout comes from width and height (`utils/tableLayoutMode.ts`), never from a device list: `portrait`, `landscape` (height up to 520: action column on the right), `column` (touch, or where the floating console would lie on a stool) and `desktop`. The console gives way only where a round stool really reaches into it (`desktopConsoleFits`); 9 seats at 1920 x 1080 keep it.
- Phones show the desktop table (luis, 2026-12-16): the same stools and the same painted table, only the long axis stands upright (`scripts/build-portrait-table.py`). Never a second identity, never a CSS table.
- Portrait has two densities: 2 to 6 seats with larger card backs side by side and the own chips on the cloth (`roomyGeometry`); 7 to 9 seats with tight lanes (`compactGeometry`).
- The phone table keeps its size during a hand: every dock state fits `--m-dock-h` (72px); the amount row and the sticker row lift the finished table with one transform (`useStageLift`).
- One action session for all layouts (`useBetDraftController`, `utils/actionSession.ts`): turning or resizing never changes or sends a decision.
- Choosing an amount (luis, 2026-12-23): a quick size shows the amount that is bet and, smaller above it, its share of the pot. True fractions are written as such ("½ Pot", "Pot"). Never the same amount twice (`QuickSizes`, `buildPresets`). The slider gives small amounts more room (`sliderFraction`).
- Tap targets are at least 44 x 44px and never overlap a neighbour.

## Places on the table
- Cards, personal stacks and the puck lie on the felt between rail and betting line, bets inside the line on the way from the stool to the middle, clear of board and pot (luis, 2026-12-16). These points are computed: `node --experimental-strip-types scripts/compute-zone-anchors.ts`, then `node scripts/compute-show-landing.mjs`. Never edit `seat-layouts.json` by hand (`tests/tableChipGeometry.test.ts`).
- On the wide table the amount of every bet stands right of its chips. The band between line and board takes one chip in height, with the same air above and below; the board lies as low as pot chips and pot number allow. The own bet lies right of the pot, never so close that it reads as a part of it.
- Portrait: a bet lies at its owner's cards (two bets at least 44px apart at 360px), the puck fully on the blue felt, the amount of the pot and below it its chips on the middle axis. Pot, bets with their amounts, cards and puck never touch, for every number of players and with millions (`scripts/qa/clear-cloth.mjs`).
- Text beside a stool (WIN, last action, hand strength) has its own area: never on wood, a card, a stool or the status line (`calloutSide`, `scripts/qa/text-zones.mjs`). The hand strength grows downward from the stool's centre line; in landscape it stands left of the own stool and breaks after the hand's name.
- An opponent's "+N" stands free of everything else and always fully on the cloth or fully on the floor, never on the maple. Upright the seats at the sides show it on the cloth beside their hand, at 9 and 3 o'clock of 8 and 9 seats under it, the seats at the top on the floor above or beside the stool (`winLabelAt`). On the wide table it stands on the floor at the outer side of the stool, away from the rail (`winPlace`); a long one steps down before the edge of the window (`scripts/qa/win-label.mjs`, `beside-seat.mjs`).
- The stack on a stool is plain text. Chips or BB is switched only at the top left.

## Cards
- One back per mode (`cardBackSrc`) for every face-down card (luis, 2026-12-16). Exception (luis, 2026-12-21): a player's equipped deck on that player's own cards (`<SeatDeck>`). Board, Abrechnung and lobby keep the mode's back (`scripts/qa/cardbacks.mjs`).
- Card faces are red and black like real cards (luis, 2026-12-24: "nur Rot und Schwarz"). Whoever prefers it gives every suit its own colour ("Vierfarbig", "Leichter auseinanderzuhalten"); only that player sees it. Always chosen by pictures (`SuitColorChoice`): at the table under "Einstellungen" in Menü or Abrechnung, and in the Atelier. Every open card is a `CardFace` or takes `useSuitColors`, no path is written by hand. The cards are made by `scripts/build-cards.py`. In words a suit is a "Zeichen", never a "Farbe".
- All timings live in `src/config/cardMotion.ts` (luis, 2026-12-21: "wirkt immer noch unsmooth und buggy"). A card flies on its back and turns as it lands, one movement with one ease; the whole `transform` is animated so it runs smoothly (`scripts/qa/card-motion.mjs`).
- A card enters once. Turning the phone or a new connection places cards, it does not deal them again (`utils/dealLedger.ts`).
- The next hand is dealt when the old cards have left (`dealLeadS`). The hand strength names a card only when its face shows.
- Shown cards are thrown onto the felt (`TableShowCards`), never turned over at the stool. A shown hand never lies on another hand, the board, the pot line or the wood (`scripts/qa/shown-hands.mjs`). The own one lands on the free cloth beside the own stool, as large as the number of players allows: at least a board card, always larger than the others.
- On the wide table the own cards are at least 1.25 times a board card and lie left of the middle, puck and own chips right of them (`tests/tableChipGeometry.test.ts`).
- The puck lies at its stool. When a shown hand or three own cards need the place, it moves to the nearest free cloth (`utils/puckSpot.ts`).
- With side pots the pot line counts them: "3 Pots 1.250". On a phone on its side the word gives way to a long number.
- A swipe folds only past 48px on a real release, never on `pointercancel` (`scripts/qa/swipe-fold.mjs`).

## Chips
- Chips never blink, jump or change size on their way from stack to bet to pot (luis, 2026-12-21: "buggen beim in die Mitte Schieben"). A flight starts and lands exactly on the resting pile; the sweep waits for the last call; the pot counts up when the chips arrive; new board cards come after that (`scripts/qa/chip-motion.mjs`).
- One value has one colour, a table uses at most four values (luis, 2026-12-22: "die ändern manchmal die Farben"). Chips are only moved (`utils/chipLedger.ts`), a pile is never rebuilt from its amount. They slide below the board and the pot amount and lie in the middle until they leave for the winner (`scripts/qa/chip-colors.mjs`).
- Chips are never black (luis, 2026-12-21): clay colour lies under every picture, the pictures are loaded with the cards, nothing in a moving pile uses `filter` or `mix-blend-mode` (`scripts/qa/chip-paint.mjs`).
- Every player's stack, bets and flying chips wear their own chip set, for everybody and also for whoever only watches (luis, 2026-12-24: "jeder quasi seinen individuellen Chip-Skin"). The pot wears the set of whoever has put the most into the hand; on equal amounts of whoever was there first (the raiser). It changes only when a sweep lands. A set never changes the colour of a value (`scripts/qa/chip-colors.mjs`).

## Showdown and win
- Order: last action, bets to the pot, cards, winner mark, payout. An all-in goes the same way with flop, turn and river one after another (`scripts/qa/showdown.mjs`, `showdown-allin.mjs`).
- WIN, the rim and the payout belong to the prize that was fought for. An uncalled bet that comes back is never a win; "+N" only for a real gain (`scripts/qa/winner-identity.mjs`).
- The own gain is the largest number on the screen while it stands there, larger than the pot. Up to three big blinds (stolen blinds) and the wins of others show the same movement smaller (`src/components/table/winLook.ts`). A won pot counts in the stack once it has landed.
- When somebody else wins (luis, 2026-12-26: "rot umrandet", "da drüber stehen Flush"), the cards of their hand are raised in a red frame, on the board and in their hand, and the name of the hand stands on a small plate above them. The own winning hand gets the same treatment in green. The same for whoever folded or watches. The own beaten hand lies flat in a thin white frame. The name stands over the middle of the raised cards and gives way only within their width; it never lies on a card, a stool or the pot. Only where a shown hand takes all of that width it moves beside it, rather off the board than above a card that did not win; it covers chips only where every other place is taken (`WinningHandName`, `scripts/qa/opponent-wins.mjs`).
- "Geteilter Pot" only when the five-card hands are equal (`winnersTie`); main pot and side pot to different players reads "X und Y gewinnen".
- A win moment plays inside its stool, never over name, cards or bets, at most 1.5s, and follows "Effekte anderer dezent" for other seats (`scripts/qa/cosmetics.mjs`).

## Motion
- Nothing flashes: what appears swells softly and leaves softly (luis, 2026-12-16: the short pulse looked cheap). The clocks stay in place on every stool and cross-fade when the turn moves on (`utils/turnHandoff.ts`).
- "Nächster Tisch" works like the next video in Reels (luis, 2026-12-24: "der Hintergrund quasi bestehen bleibt und einfach nur den Tisch durchwischt"): the floor stands still, the table steps back a little, is swiped up, the next one follows from below and comes closer. Nothing moves sideways, no loading screen, no edge of a room is ever visible (`src/room/tableSwipe.ts`, `scripts/qa/table-swipe.mjs`).
- Only transform, opacity and colour change on the table. "Weniger Bewegung" in the system settings replaces flights by fades: a thing is at its new place at once and fades in there (`scripts/qa/table-motion.mjs`).

## Stickers
- Phone upright (luis, 2026-12-21: "Das ist nicht clean, das soll 1 sein"): one row of eight bare stickers between table and buttons, no box, no tray. They fan out of the smiley and grow under the finger; tap picks, press-and-slide picks, letting go beside the row sends nothing. The sent one flies to its stool, and there are never two at once. Only the player closes the row, never the own turn (`scripts/qa/sticker.mjs`, `sticker-air.mjs`).
- The table glides up and down for the row (luis, 2026-12-24: the old way felt "zu plötzlich, unberechenbar und buggy"): it sets off softly at once and arrives softly, the same in both directions (`--ease-lift`, `--dur-lift`), as one picture that is not drawn anew on the way. The stickers fan out when the own stool has left their line, the button keeps its size (`scripts/qa/sticker-glide.mjs`).
- Phone on its side: one row through the own stool, four on each side, through its lower half where the own cards reach down beside it; with 8 and 9 seats the crown.
- Desktop (luis, 2026-12-16): opens by a click on the own name circle, never on hover. Eight stickers outside the circle, as a ring or as a crown where the ring does not fit (`utils/stickerMenu.ts`). It closes 300ms after the mouse has left, a pick closes at once.
- A sent sticker stands whole on the screen over its stool, clear of the status line, names, stacks and cards.
- With stickers switched off there is no sticker control at all.
- Things to throw (luis, 2026-12-26): only tomato, poop and snowball, all free. Each is two pictures, in the air and after the hit (`THROW_ART`).

## Floppy, the little croupier
- Look (luis, 2026-12-23, card "Welcher soll Floppy werden?": "Dealer-Button"): a thick ivory dealer button with a small engraved face, six indigo inlays and a thin red line around its side, without arms and legs. He is a photo luis made with Gemini (`scripts/floppy/`), cut out and set in motion, never drawn or modelled by code: every figure made that way looked cheap to him. A new face is a new picture in `scripts/floppy/faces/`. `scripts/build-floppy.py` makes the sheet and `src/croupier/figure.json`; neither is edited by hand. His name stands only in `src/croupier/name.ts`.
- New players (luis, 2026-12-22): whatever public or ranked round they pick, they first play up to ten hands in an intro round (`INTRO-` code) with others at the table and no clock of their own. There he explains by himself, each thing in the moment it happens. An invitation leads straight to the friend's table, with the normal clock; when it runs out he is sorry and explains the same thing again on the next turn.
- In the very first hand he speaks only about the own cards, Fold and Call or Check; the blinds and raising follow in the second (luis, 2026-12-25).
- "Hab ich verstanden" stands on every explanation and ends it for good. From then on he waits small beside the own seat; the switch "Floppy" in the menu takes him away.
- He asks once which card colours the player wants, with both looks as pictures, between two hands or after a fold; to new players after the explanations of that moment. A tap changes the cards on the table at once, "Fertig" keeps what is chosen, closes the note and leaves the player alone for the rest of that hand (luis, 2026-12-25). The note keeps its place while cards are dealt. On the own turn the question steps back and, without an answer, comes again (`scripts/qa/floppy.mjs`, scene `colors`).
- While he is asked ("Was möchtest du wissen?") a tap on the table only explains and never plays. The clock runs on.
- He speaks on a small sheet of ivory paper: a title and at most two short sentences that fit the hand on the table. What he means lies in a soft light while the rest of the room goes darker, no frames and no arrows. The note never covers the own cards, the own stool or the button it explains (`tests/croupierPlaces.test.ts`, `scripts/qa/floppy.mjs`).
- He looks where he goes. On level ground he rolls: the rim turns with the way and stops as it started, the plate with the face stays upright, and leaning he rolls with it, so his edge never slides. Over the own cards he hops, and he looks over them while they cover his lower edge. He points by leaning towards a button. On the upright phone the table makes room for him (`useStageLift`).

## Menus, drawers and dialogs
- Menü, Abrechnung and Host-Steuerung are side sheets (`drawers.css`). The own place with sitting out and leaving comes first.
- Every on/off setting is a `KyotoSwitchRow` (luis, 2026-12-16).
- While a dialog is open no table shortcut reaches the game (`isModalOpen`). Every dialog closes with Escape and keeps Tab inside (`useDialog`). No browser `confirm` or `alert`: a step that hurts asks once in place. A button that would change nothing is disabled. Equal stacks share a place (luis, 2026-12-21; `scripts/qa/table-logic.mjs`).

## Player window, friends and party
- Player window (luis, 2026-12-24: "kleines, clean Fenster", "schnell wieder raus", "in diese Spielrunde reinpasst"): a tap on a stool, a name in the ranking or a friend opens it beside what was tapped. It never locks the table: X in the corner, Escape, a tap beside it or a second tap on the same person closes it, and a tap on Fold folds at the same time. It leaves the own cards, the buttons and the status line free (`useWindowPlace`, the same for "Freunde einladen", `scripts/qa/player-window.mjs`).
- Inside: name, league and RP, one column of numbers, the best hand as real cards, one row of buttons. No picture of a person, no chart, no tile per number. Shares are percentages for everybody, never "7 von 7" for one and "94 %" for the next (luis, 2026-12-24). Without numbers it says so in one sentence.
- In a friend's window "Ihr beide" tells how it stands: hands together, how often you win, the biggest pot. In the own window one sentence says how the last week differed from the one before. Both only in the lobby; at the table a friend has one line more, "Gegen dich gewonnen", so the window stays small (2026-12-25).
- Floppy answers "War mein Call richtig?" after a lost hand only when he is asked, with a chance and a price, never with blame and never while the hand runs (2026-12-25).
- Green is the colour of friends (luis, 2026-12-24): "Freund hinzufügen", "Annehmen" and "Einladen" carry it, one per person. The main button stays for playing.
- The friends list belongs to accounts only; a guest sees the same gate as in Competitive. "Freunde" stands with the own numbers at the right of the top line, not among the destinations: a red point for somebody who waits, a green one or a number for friends who are around. Where the line gets tight the word "Freunde" goes first, then the own name shortens, nothing runs over the edge (`scripts/qa/lobby-top.mjs`).
- The numbers in the top line (luis, 2026-12-24: "nicht verständlich, wozu gehörig die 4940 sind und was die 0 sein soll"): each one always carries its unit, "4.940 Chips" and "96 RP". What finds no room on a very narrow screen leaves as a whole. A guest sees no RP, and no currency is shown that nothing can earn.
- One state per friend: Online, Spielt gerade, Spielt Competitive, Hat gerade keine Zeit, Offline. "Einladen" and "Zuschauen" only show where they can work.
- "Zuschauen" (luis, 2026-12-26) stands under "Heute", in the list and in the window of a friend who sits at a table, in green. It leads to that table without a seat; a free one is taken with a tap, and without one you look on. At a Competitive table friends only look on (luis, 2026-12-26: "da kann man sich dann halt nicht an den Tisch setzen"): empty stools offer nothing there, one line says where to play. Never in an intro round.
- A party sits on the stools of the table. Somebody who has not answered yet sits in the shade.
- A message from friends is one plate at the top middle, below the status line, never over a stool, cards, buttons or that line, and leaves by itself. Upright the table steps back below it. On a wide table it stands beside the highest stool, and on a low one the table moves down a little (`handStatus.css`, `useStageLift`).
- Simulated players are friends like all others (luis, 2026-12-24): not always online, 65 of 100 say yes, and nobody is free while the same name sits at a table (`party/social/persona.ts`).

## Sharing a hand
- "Hand teilen" (luis, 2026-12-25: "Alles geil setz ruhig alles chronologisch nacheinander um") is one quiet button that only comes after a hand worth it: beside "Zeigen", in the dock on the upright phone, in the column on its side. It leaves with the next hand. The window behind it follows the rules of the player window. Own cards nobody has seen stay out unless the switch is turned on.
- The page of a shared hand is the real table with the usual movements, never a film or a list. Its controls stand where a player's buttons stand: the sentence, the streets, play or pause, stickers and the one main button "Selbst spielen" (`scripts/qa/share-hand.mjs`).
- A sentence about a hand is short and only says what the link shows.

## Lobby
- A game screen, not a website (luis, 2026-12-16): the room with the table fills the window (`LobbyStageCanvas`); the top line with Casual, Competitive, Challenges, Rangliste and Atelier and the lower menu stand on the room without a box around them. No cards, no sheets side by side, no second level of tabs.
- The table in the room reacts to stake, buy-in and blinds (`stageScene.ts`). On phones the whole table fits above the menu; below about 110px of room it steps out (`is-cramped`, `useTablePlace.ts`). On a phone on its side Competitive and "Tisch erstellen" take the whole width, without the table. While Challenges, Rangliste or Atelier is in front the room is dimmed.
- Buy-in uses `BuyInScale`, never a browser slider. An error keeps its retry in view.
- Own tables (luis, 2026-12-22): "Tisch erstellen" asks "Privat" or "Öffentlich". No word about bots and no switch for them. A public table starts with its host alone and fills over time (`party/publicCrowd.ts`). Watching stands in the corner of the action console and spells out "Big Blind: N" (`scripts/qa/open-table-local.mjs`).
- Three cards (luis, 2026-12-24: "anschaltbare Regel für öffentliche Tische"): the line "Drei Karten" with "Aus" and "An" stands in "Tisch erstellen" only at "Öffentlich". Switched off, nothing at the table hints at it. Switched on, the dealer gets two buttons in the place of the action buttons for 3 seconds, a line above them shows the time, without an answer it is two. The own three cards lie open, each a finger wide; a tap lays one down and the other two close up to the pair in one movement. Opponents show a third back until theirs is gone (`scripts/qa/three-cards.mjs`).
- Casual menu (luis, 2026-12-22: "noch zu unübersichtlich"): one task owns the menu at a time (start, Tisch erstellen, Dein Tisch ist bereit, Mit Code beitreten), never two forms on one screen. A setting is one line, name left and equal cells right, one choice row per setting (`Choice`), no naked number field with a unit behind it. The main button never scrolls away, folded options say what they are set to, and the table above shows blinds, seats and stack live. "Zuletzt gespielt" lists only tables with a CLUB code (`tableSetup.css`, `scripts/qa/lobby-casual.mjs`).
- Sign-in (luis, 2026-12-22): "Mit Google anmelden" white with the four-colour G, "Mit Discord anmelden" `#5865F2` with the white symbol, same size, marks never tinted.

## Competitive, summary, ranking
- No box in a box: player header without a frame, the four stakes as one list, locked ones readable with "Ab N RP" (luis, 2026-12-16).
- Ranking Points only with an account (luis, 2026-12-23: "weil man auch nur mit Konto Competitive spielen kann"). For a guest "Competitive" stands greyed out in the top line with a small lock beside it and can still be tapped: the view is darkened, says that an account is needed and leads to the sign-in (`AccountGate`). Casual stays open to everybody.
- New chips cost Ranking Points (luis, 2026-12-26: "Ranking-Punkte investieren"): the stake that needs chips names chips and price in its quiet line, the main button asks once in place and says what is left afterwards, also when that costs the league. Each further refill of the day is dearer. Nobody pays for a table the payment would close, and whoever is short of RP gets the free chips once a day (`shared/competitive/refill.ts`).
- Bronze is the easy league (luis, 2026-12-26: "noch echt viel zu schwer, aus Bronze Richtung Silber zu kommen"): the lower the stake, the less a loss costs. Below the own league the quiet line says that wins count half.
- Challenges (luis, 2026-12-23: "Ja, so einbauen"): one reading view with day, week, Handbuch and Meilensteine. Real cards show each hand, in the shade until it was won once; bar and count both belong to the running stage, which stands beside the name as "Stufe 2 von 4" (luis, 2026-12-24); what is finished gets a green check in the lower corner of its cards, a milestone behind its name (luis, 2026-12-24); no box, no trophy, no medal. At the table one quiet line says what moved, never over cards, bets or buttons (`ChallengeNote`). The summary names the challenge part of the RP. They count at every public table, Casual and Competitive, never in private rounds.
- After the match a full screen with one open column: big real RP change, three figures side by side, no frame, no table of labels. It never shows a loss that the floor of 0 RP swallowed.
- The season ranking (luis, 2026-12-22: "ein bisschen realistischer") plays simulated sessions under the real rules (`seasonField.ts`), nobody's numbers are typed in. Equal RP share a place; without a ranked hand there is no place. It must become real results before prizes or money depend on it.

## Atelier and bots
- League rims (luis, 2026-12-24): the wooden rim of the own stool can be swapped for the one of a league: satin bronze, brushed silver, gold, fluted platinum, blue cut diamond, deep red lacquer between gold for Meister (darker than the vermilion that signals something). Rendered in Blender (`scripts/build-stool-rims.py`), never edited by hand. They are earned by reaching the league with an account, never bought, and stay for ever (`shared/challenges/keepsakes.ts`). Simulated players show the rim of the league the Rangliste gives them, about six in ten.
- Only pieces with a finished picture are shown, a set only when all of its pieces have one; no struck-out prices (luis, 2026-12-25).
- Atelier (luis, 2026-12-21: "Man soll auch draufdrücken können und sehen wie es aussieht"): a tap on any piece opens the try-on at a table; only "Tragen" or "Set anlegen" wears it. Pieces are rendered pictures, never drawn icons.
- Tables (luis, 2026-12-24: "kann auch bei öffentlichen tischen vom creator geändert werden"): the shelf "Tische" and the line "Tisch" in "Tisch erstellen", where the worn one is preselected. Everybody at a table a player made, private or public, sees the skin its creator chose; the server checks it and fixes it when the table is made. The built-in public rounds and Competitive always have the house table. A new skin is one line in `catalog.config.ts` plus its pictures (`tests/tableSkin.test.ts`, `scripts/qa/table-skin.mjs`).
- Bots (luis, 2026-12-21: "manche krass und manche weniger krass, manche nur 1") keep one look for their whole stay (`party/botLook.ts`): about half wear nothing, one in ten a whole set. They wear only what a player can wear now. No bot is marked (luis, 2026-12-24: "die Dinger mit Bot-Kennzeichnung und so, die sollen raus"): no sign on the stool, and their player window is the one of any player.

## Checks
- A check in `scripts/qa/` ends with its real result. `node scripts/qa/run-all.mjs` runs all of them, `--core` the short set.
- Speed is measured on the finished build (`scripts/qa/perf.mjs`). `scripts/qa/webkit.mjs` is WebKitGTK, not Safari on an iPhone.
- After a visual correction by luis, change the rule of that topic here and add a check where one is possible.

## Evening and "Heute" (2026-12-25)
- The look back fills the screen without a frame: the result, the hand of the evening in real cards, one main button. While others still play nobody is asked away: no main button then.
- The waiting table asks people over in the middle of the cloth: link and QR code, clear of the stools. The places of the
  board step back while a note lies there.
- "Heute" holds only things that exist, most urgent first, and never pushes the table out of the lobby: two lines, one on a short phone, none on a phone on its side where the height does not reach for it.
- A shared hand uses the real table and the dock of a player. Question and answer take the same room, so the table never moves. No reward, no streak.
- No hand of the day (luis, 2026-12-26: "komisch"): the lobby gives nobody a puzzle to solve.
- A board that comes twice uses the one row of cards twice, one after the other. The two answers stand where fold, call and raise stand, the status line says which time it is.
- A tournament stays the same table: the next blinds stand as one quiet line beside the running ones (on a phone only the time), places on the stool's state line, the result is the look back with places instead of amounts. No trophies, no confetti.
- A planned evening is the real table with its date on the free cloth: whoever says yes takes a stool, the free ones stay bare (DESIGN.md 10, "Frei"). The dock asks one thing at a time; calendar, reminder and taking back are quieter than the one main button.
- Notifications are off until somebody switches them on, one line per kind in the account, no window that asks for them. Where a browser cannot, a sentence says what to do instead of a dead switch.
