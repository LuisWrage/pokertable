import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { useTableArt } from '../../hooks/useTableArt';
import type { CardCode, PublicTableState } from '../../../shared/types/protocol';
import { stickerById } from '../../../shared/cosmetics/loadout';
import type { EmojiEvent, TomatoEvent } from '../../hooks/useRoomConnection';
import { fmtOnTable } from '../../../shared/utils/format';
import { potDetail, potWord } from '../../utils/potLine';
import { tabledCardMask, visibleCardMask } from '../common/game';
import BetTag from './BetTag';
import BoardSlots from './BoardSlots';
import { useDealLead } from '../../config/cardMotion';
import { useBoardLead, useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { betSeed, buildHeroRow, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import ChipFlightLayer, { betPileMax, useChipFlights } from './ChipFlightLayer';
import ChipStack from './ChipStack';
import DealerPuck from './DealerPuck';
import { EmptySeat } from './EmptySeat';
import { HandHighlightProvider } from './handHighlightContext';
import HeroChipBetting from './HeroChipBetting';
import HeroStickerCircles, { useStickerHoverIntent } from './HeroStickerCircles';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useDismiss } from '../../hooks/useDismiss';
import type { ThreeCardHand } from '../../hooks/useThreeCardHand';
import ThreeCards from './ThreeCards';
import HoleCards, { heroThreeStep, HOLE_GEOMETRY, type FoldDrag } from './HoleCards';
import TableShowCards from './TableShowCards';
import MuckPeek from './MuckPeek';
import { heroHandOf, heroMuckKey, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded, rememberHeroHand } from '../../utils/heroMuck';
import { nextMuckedHand, shouldShowMuck, type MuckedHand } from '../../utils/dragFold';
import WinPlus from './WinPlus';
import TomatoThrowOverlay from './TomatoThrowOverlay';
import { COMMUNITY, FOLD_HINT, OVERLAY_ANCHOR, STAGE_H_CQW, TABLE_FRAME, TOMATO_BUTTON, centerFor, layoutFor, offsetCqw, onCloth, slotFor, type SlotLayout } from './layout';
import PotCluster from './PotCluster';
import Seat from './Seat';
import SeatActionCallout from './SeatActionCallout';
import { winLook } from './winLook';
import WinningHandName from './WinningHandName';
import { boxAt } from '../../utils/handNamePlace';
import { puckSpot } from '../../utils/puckSpot';
import { WinOrder, computeShowdown, lookFor } from './showdown';

type Point = { x: number; y: number };

/**
 * Text area of a seat's action callout. Own seat: right of the stool (the hand strength lies left of it). Top-centre
 * seat: right of the stool (the status line lies above). Bottom row: below the stool, on the dark floor (above lie
 * the bright rail and that seat's cards). On a phone on its side the whole top row lies right below the status line:
 * on the outer side of the stool; there the stools are large against the table, so the lower half has its place below.
 * Everyone else: above the stool.
 */
function calloutSide(stool: Point, isMe: boolean, compact = false): 'above' | 'below' | 'left' | 'right' {
  if (isMe) return 'right';
  if (stool.y < 16 && Math.abs(stool.x - 50) < 6) return 'right';
  if (compact && stool.y < 20) return stool.x < 50 ? 'left' : 'right';
  if (stool.y > (compact ? 52 : 62)) return 'below';
  return 'above';
}

/** The narrowest room (px) in which "+1.250" stands beside a stool. */
const WIN_BESIDE = 66;
/**
 * The gain of a hand ("+140") stands on the floor at the outer side of the stool, never on the rail. At the top and at the
 * bottom that is beside the stool, clear of the status line, the ranking and the own gain; at the sides, and where the
 * window ends too soon, it is above or below, and there the number grows away from the table. Only at the lower right of a
 * phone Floppy stands on that side, and it grows towards the middle. `--win-room` ends at the edge of the window (`free`:
 * the floor beside the middle of the stool in cqw, beside its rim in px) and before the number of a neighbour in `others`
 * who wins too.
 */
function winPlace(stool: Point, compact: boolean, free: (stool: Point) => { cqw: number; beside: number }, others: Point[]): { css: string; style?: CSSProperties } {
  if (Math.abs(stool.x - 50) < 6) return { css: 'is-right' };
  const { cqw, beside } = free(stool);
  const right = stool.x > 50;
  const callout = calloutSide(stool, false, compact);
  const side = (stool.y < 20 || callout === 'below') && beside >= WIN_BESIDE ? (right ? 'right' : 'left') : callout;
  if (side === 'above' || side === 'below') {
    if (right && stool.y > 65) return { css: `is-${side} grows-left`, style: { '--win-in': '-2px' } as CSSProperties };
    return { css: `is-${side} grows-${right ? 'right' : 'left'}`, style: { '--win-room': `calc(${cqw.toFixed(2)}cqw + var(--win-in))` } as CSSProperties };
  }
  const next = others.find((o) => o.x > 50 === right && Math.abs(o.x - 50) > Math.abs(stool.x - 50) && o.y < 50 && stool.y < 50 && calloutSide(o, false, compact) === 'above');
  return { css: `is-${side}`, style: { '--win-room': next ? `calc(${Math.abs(next.x - stool.x)}cqw - var(--beside) - var(--win-in) - var(--space-3))` : `calc(${cqw.toFixed(2)}cqw - var(--beside))` } as CSSProperties };
}

/** Is this the seat at the top centre, right under the status line? */
const underStatusLine = (stool: { x: number; y: number }): boolean => calloutSide(stool, false) === 'right';

/** Stage narrower than this (phone landscape): 3 hero columns so every hit target keeps its width. */
const COMPACT_STAGE_PX = 760;

/** Width of the stage (px), and how much of its empty floor lies outside of the window on each side (landscape.css). */
function useStageSize(ref: RefObject<HTMLDivElement | null>): { stageW: number; outside: number } {
  const [size, setSize] = useState({ stageW: 1440, outside: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (stageW: number) => setSize({ stageW, outside: Math.max(0, -parseFloat(getComputedStyle(el).marginLeft)) });
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) measure(e.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

interface TableStageProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  /** Absent where nobody can sit down (a replay). */
  onEmptySeat?: (seatIndex: number) => void;
  /** Hero sticker circles next to the hero's own name circle (hover / tap). */
  stickerOpen: boolean;
  onStickerOpenChange: (open: boolean) => void;
  onStickerPick: (emojiId: string) => void;
  stickerCooling: boolean;
  overlay?: ReactNode;
  /** Hero micro bar (hand readout), directly below the hero's hole cards while the hero is seated. */
  heroCaption?: ReactNode;
  /** The own hand while it has three cards (three-card rule); it stands in for the pair. */
  threeCards?: ThreeCardHand | null;
  /** Click on an empty-seat medallion while the hero is already seated. */
  onInvite?: (from: HTMLElement) => void;
  /** "− Betrag +" staging bar, placed directly above the hero's staged chip pile. */
  heroStagingBar?: ReactNode;
  /** Tomato throws to play (every client). Hidden while stickers / effects are muted. */
  tomatoEvents?: TomatoEvent[];
  /** Sound on for the throw + splat. */
  tomatoSound?: boolean;
  /** Hero is choosing a tomato target: every other occupied stool becomes a target. */
  tomatoTargeting?: boolean;
  onTomatoTarget?: (seatIndex: number) => void;
  /** "Tomate werfen" button, left of the hero's stool. On a phone on its side it stands outside the stage (RoomShell). */
  tomatoButton?: ReactNode;
  /**
   * Dealer only, post-hand window of a hand that ended before the river: the missing board slots show
   * clickable face-down cards ("Letzte Karten aufdecken"), see BoardSlots.
   */
  canRevealBoard?: boolean;
  onRevealBoard?: () => void;
}

/** Room a stool, a stack (with the "+N" rising from it), an opponent's pair, a bet with its amount, the pot and the dealer puck take up, in cqw. */
const STOOL_D = 7;
/** The smallest stool in px (landscape.css). */
const SMALL_STOOL = 58;
const STACK_BOX = { w: 6, h: 6, up: 1.8 };
const OWN_STACK_BOX = { w: 9, h: 5 };
const BET_BOX = { w: 10.3, h: 3, right: 3.35 };
const POT_BOX = { w: 14.4, h: 4.6 };
const PAIR_BOX = { w: 5.6, h: 4.8 };
const PUCK_D = 2.4;
/** A card is this much higher than wide; the tilt of a landed pair adds a little. */
const CARD_RATIO = 196 / 140;
const TILT_AIR = 0.4;
/** The cloth at the height of the line above the board (cqw). */
const CLOTH_ABOVE_BOARD = { from: 20, to: 80 };
const BOARD_CQW = { cx: COMMUNITY.centerX, cy: (COMMUNITY.centerY * STAGE_H_CQW) / 100, cardW: COMMUNITY.cardWidthPct, gap: COMMUNITY.gapPct };

const pct = (n: number) => `${n}%`;
const NO_FX: SeatActionEvent[] = [];
const at = (p: { x: number; y: number }): CSSProperties => ({ left: pct(p.x), top: pct(p.y) });

export default function TableStage({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onEmptySeat, overlay,
  stickerOpen, onStickerOpenChange, onStickerPick, stickerCooling,
  heroCaption, threeCards = null, onInvite, heroStagingBar,
  tomatoEvents, tomatoSound = true, tomatoTargeting = false, onTomatoTarget, tomatoButton,
  canRevealBoard = false, onRevealBoard,
}: TableStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const betDraft = useBetDraft();
  const table = useTableArt(state.config.tableSkinId);
  const n = Math.min(9, Math.max(2, state.config.maxSeats));
  const slots = layoutFor(n);
  const center = centerFor(n);
  const hero = mySeatIndex ?? 0;
  const bb = state.config.bigBlind;
  const live = state.street !== 'waiting' && state.street !== 'showdown';
  const settled = !live;
  const winners = state.lastHandLog?.handId === state.handId ? state.lastHandLog.winners : [];
  const fmt = (v: number) => fmtOnTable(v, bb, showBB);
  const slotOf = (seatIndex: number) => slots[slotFor(seatIndex, hero, n)];

  const showdown = useMemo(() => computeShowdown(state, mySeatIndex), [state, mySeatIndex]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const events = useSeatActionEvents(state, { heroPlayerId: mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null });
  const { smallBlind, bigBlind } = state.config;
  const chipSet = useMemo(() => tableChips(smallBlind, bigBlind), [smallBlind, bigBlind]);
  const { stageW, outside } = useStageSize(stageRef);
  const compactRow = stageW < COMPACT_STAGE_PX;
  const winFree = ({ x }: Point) => {
    const cqw = Math.min(x, 100 - x) - (outside * 100) / stageW;
    return { cqw, beside: (cqw * stageW) / 100 - 0.6 * Math.max(SMALL_STOOL, (STOOL_D * stageW) / 100) };
  };
  /** The own stack as a row of grab handles: on a small table three closer ones, clear of dealer puck and staged pile. */
  const columnPitch = Math.max((30 * stageW) / 1440, compactRow ? 20 : 24);
  const heroRow = (available: number, stack: number, seatIndex: number) =>
    buildHeroRow(available, stack, chipSet, seatIndex, { columns: compactRow ? 3 : 4, pitch: (columnPitch * 1440) / stageW });
  const { flights, winLabels, betHold, stackHold, betChips, potPile, potSkin, potPulse, removeFlight } = useChipFlights(state, events, slotOf, center, {
    ownGlide: betDraft?.ownGlideRef,
    stackPile: (seatIndex, stack) => (seatIndex === mySeatIndex ? heroRow(stack, stack, seatIndex) : undefined),
  });
  const boardLead = useBoardLead(state);
  const dealLead = useDealLead(state);
  const fxBySeat = useMemo(() => {
    const m = new Map<string, SeatActionEvent[]>();
    for (const ev of events) {
      const list = m.get(ev.playerId);
      if (list) list.push(ev);
      else m.set(ev.playerId, [ev]);
    }
    return m;
  }, [events]);
  const handOver = settled || state.lastHandLog?.handId === state.handId;

  const dealerSlot = state.dealerSeatIndex >= 0 ? slotOf(state.dealerSeatIndex) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
  const winLookOf = (playerId: string) => winners.some((w) => w.playerId === playerId)
    ? winLook(playerId === heroSeat?.playerId, state.lastHandLog?.winnerNet?.[playerId], bb) : null;
  /** The hand strength makes room for the own gain before it comes. */
  const heroWin = heroSeat && winLookOf(heroSeat.playerId);
  const heroHandSpot = heroWin === 'own' ? ' has-win' : heroWin === 'own-small' ? ' has-small-win' : '';
  const heroSlot = slots[0];
  // Floor between the own stool and the next stool to its left on the bottom row (centre to centre, cqw): the
  // phone landscape layout sets the hand strength there and wraps it inside this room.
  const handRoomCqw = useMemo(() => {
    const hero = slots[0]?.stool;
    if (!hero) return 40;
    const left = slots.slice(1).map((sl) => sl.stool).filter((st) => st.x < hero.x && st.y > 60);
    return left.length ? Math.min(40, hero.x - Math.max(...left.map((st) => st.x))) : 40;
  }, [slots]);

  // ---- hero's own folded hand: client-only muck pile (never sent to anyone), dropped with the next hand ----
  // The pair is remembered above the layout switch (utils/heroMuck.ts): after a rotation the pile lies there at once.
  const heroCards = (heroSeat?.holeCards?.filter(Boolean) ?? []);
  const heroStatus = heroSeat?.status ?? null;
  const muckKey = heroSeat?.playerId ? { roomCode: state.roomCode, playerId: heroSeat.playerId, seatIndex: heroSeat.seatIndex, handId: state.handId } : null;
  const muckKeyStr = muckKey ? heroMuckKey(muckKey) : '';
  keepOnlyHeroHand(muckKey);
  if (muckKey && heroStatus !== 'folded' && heroCards.length >= 2) rememberHeroHand(muckKey, heroCards);
  const knownHero = muckKey ? heroHandOf(muckKey) : null;
  const heroFolded = heroStatus === 'folded';
  const heroCardsKey = heroCards.join('-');
  // Mounted into a hand the hero has already folded: the pile is simply there (no throw, no wait).
  const [settledHand] = useState(() => (heroFolded && !!muckKey && heroMuckLanded(muckKey) ? state.handId : null));
  const [muckedHeroHand, setMuckedHeroHand] = useState<MuckedHand | null>(() =>
    heroFolded && knownHero ? { handId: state.handId, cards: knownHero.slice(0, 2) } : null,
  );
  const followFold = useEffectEvent(() => {
    setMuckedHeroHand((cur) =>
      nextMuckedHand(cur, { handId: state.handId, status: heroStatus, cards: heroFolded ? [] : heroCards, known: knownHero ? { handId: state.handId, cards: knownHero } : null }),
    );
    if (heroFolded && muckKey) markHeroMuckLanded(muckKey);
  });
  useEffect(() => followFold(), [state.handId, heroStatus, heroCardsKey, muckKeyStr]);
  const showMuck = shouldShowMuck(muckedHeroHand, state.handId, heroStatus);


  // ---- drag the hole cards into the centre to fold ----
  const [foldHover, setFoldHover] = useState(false);
  const submit = betDraft?.submit;
  const onFold = useCallback(() => !!submit?.('fold'), [submit]);
  const foldDrag: FoldDrag = {
    enabled: !!betDraft?.opts.isMyTurn && live && !state.isPaused,
    stageRef,
    onOver: setFoldHover,
    onFold,
  };
  useEffect(() => {
    if (!foldDrag.enabled) setFoldHover(false);
  }, [foldDrag.enabled]);

  // ---- hero sticker menu: click toggles; Escape, explicit selection and outside taps close ----
  const stickerZoneRef = useRef<HTMLDivElement>(null);
  const stickerHover = useStickerHoverIntent(stickerOpen, onStickerOpenChange);
  const onOwnSeat = useCallback(
    (_pointerType: string) => {
      // Hover never opens: one click / tap / Enter toggles for every pointer type (blocked 250ms after a pick).
      // With stickers switched off there is nothing to send.
      if (!emojiMuted) stickerHover.intent.toggle();
    },
    [stickerHover, emojiMuted],
  );
  useDismiss(
    stickerOpen,
    (t) => !!stickerZoneRef.current?.contains(t) || !!t.closest('.kyoto-seat.is-hero, .kyoto-sticker-menu'),
    () => onStickerOpenChange(false),
  );

  const cqwBox = (p: { x: number; y: number }, w: number, h: number, up = 0) => boxAt(p.x, (p.y * STAGE_H_CQW) / 100 - up, w, h);
  const seated = state.seats.flatMap((s) => {
    const slot = s ? slotOf(s.seatIndex) : undefined;
    return s && slot ? [{ s, slot, open: tabledCardMask(s, state.street).some(Boolean) }] : [];
  });
  /** A hand that has been thrown onto the cloth. */
  const shownBox = ({ showCards: at, betChips }: SlotLayout) => cqwBox(at ?? betChips, (at?.fan ?? 3.3) + (at?.w ?? 3.78), (at?.w ?? 3.78) * CARD_RATIO + TILT_AIR);
  const shownHands = seated.flatMap(({ slot, open }) => (open ? [shownBox(slot)] : []));
  /** Three own cards reach further than a pair, most of all on a small stage, where a finger has to tell them apart. */
  const threeStep = heroThreeStep(stageRef.current?.clientWidth);
  const ownThree = heroSlot && threeCards?.gone === null
    ? [cqwBox(heroSlot.cards, HOLE_GEOMETRY.hero.width + 2 * threeStep + TILT_AIR, HOLE_GEOMETRY.hero.width * CARD_RATIO + TILT_AIR)] : [];
  let puckAt = state.seats[state.dealerSeatIndex] ? dealerSlot?.dealerButton : undefined;
  if (puckAt && shownHands.length + ownThree.length > 0) {
    const inHand = seated.filter(({ s }) => s.seatIndex !== mySeatIndex && s.hasCards && s.status !== 'folded' && !tabledCardMask(s, state.street).every(Boolean));
    const spot = puckSpot(
      { x: puckAt.x, y: (puckAt.y * STAGE_H_CQW) / 100 },
      PUCK_D,
      [
        ...shownHands,
        ...ownThree,
        ...inHand.map(({ slot }) => cqwBox(slot.cards, PAIR_BOX.w, PAIR_BOX.h)),
        ...seated.flatMap(({ s, slot }) => {
          const stack = s.seatIndex === mySeatIndex ? OWN_STACK_BOX : STACK_BOX;
          return [cqwBox(slot.stackChips, stack.w, stack.h), cqwBox(slot.stool, STOOL_D, STOOL_D)];
        }),
        ...seated.flatMap(({ s, slot: { betChips } }) => (s.currentBet > 0 ? [boxAt(betChips.x + BET_BOX.right, (betChips.y * STAGE_H_CQW) / 100, BET_BOX.w, BET_BOX.h)] : [])),
        ...(state.potTotal > 0 ? [cqwBox(center.potPlaque, POT_BOX.w, POT_BOX.h, 1)] : []),
        boxAt(BOARD_CQW.cx, BOARD_CQW.cy, 5 * BOARD_CQW.cardW + 4 * BOARD_CQW.gap, BOARD_CQW.cardW * CARD_RATIO),
      ],
      (at) => onCloth(at, PUCK_D / 2),
    );
    puckAt = { x: spot.x, y: (spot.y * 100) / STAGE_H_CQW };
  }
  const boardCentre = { x: COMMUNITY.centerX, y: COMMUNITY.centerY };

  return (
    <HandHighlightProvider>
    <WinOrder value={showdown.order}>
    <div className="kyoto-viewport kyoto-viewport--live" data-room-floor>
      <div className="kyoto-stage" data-room-table ref={stageRef}>
        <div className="kyoto-table-wrap" style={{ left: pct(TABLE_FRAME.centerX), top: pct(TABLE_FRAME.centerY), width: pct(TABLE_FRAME.widthPct) }}>
          <img className="kyoto-table-img" src={table.art.full} onError={table.onError} alt="" draggable={false} />
        </div>

        <BoardSlots
          board={state.board}
          handId={state.handId}
          lookOf={lookOf}
          rabbitCards={state.rabbitHuntCards ?? []}
          canReveal={canRevealBoard}
          onReveal={onRevealBoard}
          dealLead={boardLead}
        />

        <WinningHandName
          handId={state.handId}
          board={state.board}
          showdown={showdown}
          stageW={stageW}
          size={Math.max(14, Math.min(26, stageW * 0.0135))}
          geom={BOARD_CQW}
          cloth={CLOTH_ABOVE_BOARD}
          cards={seated.flatMap(({ slot, open }) => [cqwBox(slot.stool, STOOL_D, STOOL_D), ...(open ? [shownBox(slot)] : [])])}
          chips={seated.map(({ slot }) => cqwBox(slot.stackChips, STACK_BOX.w, STACK_BOX.h, STACK_BOX.up))}
        />

        <PotCluster
          center={center}
          potTotal={state.potTotal}
          pile={potPile}
          skin={potSkin}
          pulseKey={potPulse}
          word={potWord(state.sidePots)}
          text={fmt(state.potTotal)}
          detail={potDetail(state.sidePots, bb, showBB)}
        />

      {/* Seats */}
      {Array.from({ length: n }, (_, seatIndex) => {
        const slot = slotOf(seatIndex);
        if (!slot) return null;
        const seat = state.seats[seatIndex] ?? null;
        if (!seat) {
          return (
            <div className="pt-at kyoto-z-stool" key={`empty-${seatIndex}`} style={at(slot.stool)}>
              <EmptySeat seatIndex={seatIndex} canSit={mySeatIndex === null && !!onEmptySeat} onSit={(i) => onEmptySeat?.(i)} onInvite={onInvite} />
            </div>
          );
        }
        const isMe = seat.seatIndex === mySeatIndex;
        const look = winLookOf(seat.playerId);
        const mask = visibleCardMask(seat, isMe);
        const tabled = tabledCardMask(seat, state.street);
        const land = slot.showCards ?? slot.betChips;
        const geo = isMe ? HOLE_GEOMETRY.hero : HOLE_GEOMETRY.opp;
        const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
        const folded = seat.status === 'folded';
        const isActive = state.activeSeatIndex === seat.seatIndex;
        const dealFrom = offsetCqw(slot.cards, boardCentre);
        const label = winLabels.find((l) => l.playerId === seat.playerId);
        const winAt = winPlace(slot.stool, compactRow, winFree, seated.filter(({ s }) => s !== seat && winLookOf(s.playerId)).map((other) => other.slot.stool));
        const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
        const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
        const betPile = shownBet > 0 ? pileColumns(betChips(seat.seatIndex, shownBet), betPileMax(slot), betSeed(seat.seatIndex)) : null;
        /** A won pot joins the stack when it lands, not when the server books it. */
        const shownStack = stackHold[seat.seatIndex] ?? seat.stack;
        return (
          <div key={seat.playerId || `seat-${seatIndex}`}>
            {/* Player stack on the felt edge (hero: interactive betting columns + staged pile) */}
            {isMe && (
              <HeroChipBetting
                seat={seat}
                slot={slot}
                stack={shownStack}
                rowOf={(available) => heroRow(available, shownStack, seat.seatIndex)}
                columnPitch={columnPitch}
                betChips={betChips(seat.seatIndex, shownBet)}
                stageRef={stageRef}
                stagingBar={heroStagingBar}
              />
            )}
            {!isMe && shownStack > 0 && (
              <div className={`pt-at kyoto-z-stack${folded ? ' is-folded' : ''}`} style={at(slot.stackChips)}>
                <ChipStack variant="playerStack" columns={buildStackPile(shownStack, chipSet, seat.seatIndex)} skin={seat.chips} />
              </div>
            )}

            {/* Hole cards (hero in front of the stool, opponents behind it) */}
            <div className={`pt-at ${isMe ? 'kyoto-z-hero-cards' : mask.some(Boolean) ? 'kyoto-z-shown' : 'kyoto-z-cards'}`} style={at(slot.cards)} data-cards-seat={isMe ? undefined : seat.seatIndex}>
              {isMe && threeCards ? (
                <ThreeCards hand={threeCards} seat={seat} handId={state.handId} width={geo.width} step={threeStep} pairStep={geo.fan} dealFrom={dealFrom} deckScale={0.7} order={slotFor(seat.seatIndex, hero, n)} dealLead={dealLead} />
              ) : (
              <HoleCards
                seat={seat}
                isHero={isMe}
                handId={state.handId}
                mask={mask}
                tabled={tabled}
                visible={hasCards && !folded}
                folded={folded}
                dealFrom={dealFrom}
                order={slotFor(seat.seatIndex, hero, n)}
                dealLead={dealLead}
                lookOf={lookOf}
                foldDrag={isMe ? foldDrag : undefined}
              />
              )}
            </div>

            {/* Table show: tabled cards thrown onto the felt in front of the player (above chips and stools) */}
            <div className="pt-at kyoto-z-throw" style={at(land)}>
              <TableShowCards
                handId={state.handId}
                seatIndex={seat.seatIndex}
                cards={seat.holeCards ?? []}
                tabled={tabled}
                from={offsetCqw(land, slot.cards)}
                holeFan={geo.fan}
                holeWidth={geo.width}
                fan={slot.showCards?.fan ?? 3.3}
                width={slot.showCards?.w ?? 3.78}
                isHero={isMe}
                lookOf={lookOf}
              />
            </div>

            {/* Stool (data-tomato-seat: tomato impact shake anchor; hero: one anchor for stool + radial sticker orbit, so the discs glide out from behind the rim) */}
            <div
              ref={isMe ? stickerZoneRef : undefined}
              className={`pt-at kyoto-z-stool ${isMe ? 'kyoto-hero-anchor' : ''} ${isMe && stickerOpen ? 'is-orbit-open' : ''}`}
              style={at(slot.stool)}
              data-tomato-seat={seat.seatIndex}
              onPointerEnter={isMe ? stickerHover.enter : undefined}
              onPointerLeave={isMe ? stickerHover.leave : undefined}
            >
              {isMe && (
                <HeroStickerCircles
                  open={stickerOpen}
                  cooling={stickerCooling}
                  onPick={onStickerPick}
                  anchorRef={stickerZoneRef}
                  hover={stickerHover}
                />
              )}
              <Seat
                seat={seat}
                isMe={isMe}
                isActive={isActive}
                win={look}
                stack={shownStack}
                deadlineTs={isActive ? state.turnDeadlineTs : null}
                timerSec={state.turnTotalSec ?? state.config.turnTimerSec}
                bigBlind={bb}
                showBB={showBB}
                onOwnClick={onOwnSeat}
                stickerOpen={isMe && stickerOpen}
                fx={fx}
                handOver={handOver}
                clockBelow={!isMe && underStatusLine(slot.stool)}
                onTakeOver={
                  mySeatIndex === null && seat.isBot && !seat.reservedForPlayerId && state.config.mode !== 'competitive'
                    ? () => onEmptySeat?.(seat.seatIndex)
                    : undefined
                }
              />
            </div>

            {/* The tag with the last action (one per seat, above every table layer), and what a hand has brought */}
            <div className="pt-at kyoto-z-callout" style={at(slot.stool)}>
              <SeatActionCallout
                seatIndex={seat.seatIndex}
                handId={state.handId}
                events={fx}
                bet={shownBet}
                fmt={fmt}
                side={calloutSide(slot.stool, isMe, compactRow)}
              />
              <div className={`kyoto-win-at ${isMe ? 'is-own' : winAt.css}`} style={isMe ? undefined : winAt.style}>
                <WinPlus text={label ? fmt(label.net) : null} look={look ?? 'other'} />
              </div>
            </div>

            {/* Tomato target ring over every other occupied stool while the hero aims */}
            {tomatoTargeting && !isMe && (
              <div className="pt-at kyoto-z-tomato-target" style={at(slot.stool)}>
                <button
                  type="button"
                  className="kyoto-tomato-target"
                  data-qa="tomato-target"
                  aria-label={`Auf ${seat.name} werfen`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTomatoTarget?.(seat.seatIndex);
                  }}
                >
                  <span className="kyoto-tomato-target-ring" aria-hidden />
                </button>
              </div>
            )}

            {/* Street bet: clay chips + hairline amount (chips arrive via ChipFlightLayer) */}
            {betPile && (
              <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={at(slot.betChips)} data-bet-seat={seat.seatIndex}>
                <ChipStack variant="streetBet" columns={betPile} skin={seat.chips} />
                <BetTag who={seat.name} text={fmt(shownBet)} beside={betPile} />
              </div>
            )}
          </div>
        );
      })}

      {/* Dealer puck slides between seats */}
      {puckAt && <DealerPuck x={puckAt.x} y={(puckAt.y / 100) * STAGE_H_CQW} />}

      <ChipFlightLayer flights={flights} onDone={removeFlight} />

      {/* Hero's own folded cards: small, face down, private hover peek */}
      {showMuck && muckedHeroHand && <MuckPeek key={`muck-${muckedHeroHand.handId}`} cards={muckedHeroHand.cards} settled={settledHand === muckedHeroHand.handId} />}

      {/* Drag-to-fold: calm FOLD hint in the centre while the cards hover the inner betting line */}
      <div className="pt-at kyoto-z-fold-hint" style={at(FOLD_HINT)}>
        <div className={`kyoto-fold-hint ${foldHover ? 'is-on' : ''}`} aria-hidden={!foldHover}>
          Fold
        </div>
      </div>

      {/* Emoji stickers */}
      {!emojiMuted &&
        emojiEvents.map((ev) => {
          const slot = slotOf(ev.seatIndex);
          const def = stickerById(ev.emojiId);
          if (!slot || !def || state.seats[ev.seatIndex]?.playerId !== ev.playerId) return null;
          return (
            <div key={ev.key} className="kyoto-emoji" style={at(slot.emojiBubble)}>
              <img className="sticker-img" src={def.src} alt={def.label} draggable={false} />
            </div>
          );
        })}

      {/* Tomato throws: arc flight, impact splat, 1.2s stick (all clients) */}
      {!emojiMuted && tomatoEvents && tomatoEvents.length > 0 && (
        <TomatoThrowOverlay
          events={tomatoEvents}
          stageRef={stageRef}
          stoolOf={(i) => slotOf(i)?.stool}
          sound={tomatoSound}
        />
      )}

      {/* Slots owned by the HUD shell */}
      {tomatoButton && heroSeat && (
        <div className="pt-at kyoto-z-tomato-btn" style={at(TOMATO_BUTTON)}>
          <div className="kyoto-posthand-row">
            {tomatoButton}
          </div>
        </div>
      )}
      {heroCaption && heroSeat && heroSlot && (
        <div className="pt-at kyoto-z-hand" style={at(heroSlot.stool)}>
          <div className={`kyoto-slot-hand${heroHandSpot}`} style={{ ['--hand-room' as string]: handRoomCqw }}>{heroCaption}</div>
        </div>
      )}
      {overlay && (
        <div className="kyoto-slot-overlay" style={at(OVERLAY_ANCHOR)}>
          {overlay}
        </div>
      )}
      </div>
    </div>
    </WinOrder>
    </HandHighlightProvider>
  );
}
