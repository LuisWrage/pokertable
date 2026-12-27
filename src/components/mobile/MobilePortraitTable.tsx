import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { stickerById } from '../../../shared/cosmetics/loadout';
import type { CardCode, PublicTableState } from '../../../shared/types/protocol';
import { fmtOnTable } from '../../../shared/utils/format';
import { HERO_THROW_S, dealOrder, useDealLead } from '../../config/cardMotion';
import {
  HERO_CARD_FAN,
  HERO_CARD_W,
  HERO_THREE_STEP,
  OPP_CARD_FAN,
  OPP_CARD_W,
  OPP_SHOW,
  PUCK_D,
  ROOMY_CARD_FAN,
  ROOMY_CARD_W,
  ROOMY_SHOW,
  SEAT_D,
  STAGE_AIR_TOP,
  TABLE_CORNER,
  betChipsAt,
  boardBox,
  cssAt,
  heroShownBox,
  heroStackBox,
  minStageH,
  mobileLayoutFor,
  oppCardsBox,
  portraitGeometry,
  potBox,
  puckOnFelt,
  seatBox,
  shownCardsBox,
  toStagePct,
  winLabelAt,
  winLabelRange,
} from '../../config/mobileSeatAnchors';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { EmojiEvent, TomatoEvent } from '../../hooks/useRoomConnection';
import { useBoardLead, useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useTableArt } from '../../hooks/useTableArt';
import type { ThreeCardHand } from '../../hooks/useThreeCardHand';
import { betSeed, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import { heroHandOf, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded } from '../../utils/heroMuck';
import { boxAt } from '../../utils/handNamePlace';
import { puckSpot } from '../../utils/puckSpot';
import { numberEm, potWord } from '../../utils/potLine';
import type { SentSticker } from '../../utils/stickerRow';
import { tabledCardMask, visibleCardMask } from '../common/game';
import BetTag, { AmountText } from '../table/BetTag';
import BoardSlots from '../table/BoardSlots';
import ChipFlightLayer, { useChipFlights } from '../table/ChipFlightLayer';
import ChipStack from '../table/ChipStack';
import DealerPuck from '../table/DealerPuck';
import { EmptySeat } from '../table/EmptySeat';
import MuckPeek, { type MuckGeom } from '../table/MuckPeek';
import Seat from '../table/Seat';
import SeatActionCallout from '../table/SeatActionCallout';
import ThreeCards from '../table/ThreeCards';
import TomatoThrowOverlay from '../table/TomatoThrowOverlay';
import WinPlus from '../table/WinPlus';
import { HandHighlightProvider } from '../table/handHighlightContext';
import { slotFor, type CenterLayout } from '../table/layout';
import { winLook } from '../table/winLook';
import WinningHandName from '../table/WinningHandName';
import { WinOrder, computeShowdown, lookFor } from '../table/showdown';
import { DUR } from '../ui/motion';
import MobileHeroCards, { HERO_LAND } from './MobileHeroCards';
import MobileStickerBubble from './MobileStickerBubble';
import { MobileStickerTrigger, type StickerRowHandle } from './MobileStickerRow';
import PortraitOppCards from './PortraitOppCards';
import { boardGeom, stickerSpot, toSlotLayout, useStageFit, useStageLift } from './portraitStage';
import { WORDS_SHARE, stoolWords } from './stoolWords';

/** Stage width (px) at which one chip unit (--s) is 1px. */
const STAGE_REF_W = 450;
/** Width of one card of the hero's private fold peek (cqw of the portrait stage). */
const MUCK_PEEK_W = 19;

export interface MobilePortraitTableProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  /** Absent where nobody can sit down (a replay). */
  onEmptySeat?: (seatIndex: number) => void;
  stickerOpen: boolean;
  onStickerOpenChange: (open: boolean) => void;
  /** The open sticker row above the dock (RoomShell): the trigger hands a sliding finger over to it. */
  stickerRow: RefObject<StickerRowHandle | null>;
  sentSticker: SentSticker | null;
  /** Table overlay between hands: the "Hand starten" button or one short waiting line on the free cloth. */
  overlay?: ReactNode;
  /** Hand readout below the hero cards. */
  heroCaption?: ReactNode;
  /** The own hand while it has three cards (three-card rule); it stands in for the pair. */
  threeCards?: ThreeCardHand | null;
  onInvite?: (from: HTMLElement) => void;
  tomatoEvents?: TomatoEvent[];
  tomatoSound?: boolean;
  tomatoTargeting?: boolean;
  onTomatoTarget?: (seatIndex: number) => void;
  canRevealBoard?: boolean;
  onRevealBoard?: () => void;
  /** The croupier explains something at the front: the table makes room for him. */
  croupierSpeaks?: boolean;
}

/** Cloth that stays free around the dealer puck (cqw). */
const PUCK_AIR = 0.8;

/** Length of a "+N" that hangs under a shown hand and grows toward the middle (cqw). */
const WIN_LABEL_W = 19;

const NO_FX: SeatActionEvent[] = [];
const noop = () => {};
/** Up to this stage width (px, the widest phone) type keeps its phone size; on a tablet it grows with the table. */
const PHONE_STAGE_W = 460;

/**
 * Portrait phone table: the desktop table turned on its long axis. Same Hinoki rail, padded edge, Aizome cloth and
 * betting line (cut from the desktop raster), the same round stools with timer ring and seconds, the same cards,
 * chips and dealer puck; only the anchors differ (src/config/mobileSeatAnchors.ts): the hero bottom centre with
 * the big hole cards in front, up to 8 opponents along the contour. Text, cards and light stay upright.
 */
export default function MobilePortraitTable({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onEmptySeat,
  stickerOpen, onStickerOpenChange, stickerRow, sentSticker, overlay, heroCaption, threeCards = null, onInvite,
  tomatoEvents, tomatoSound = true, tomatoTargeting = false, onTomatoTarget, canRevealBoard = false, onRevealBoard, croupierSpeaks = false,
}: MobilePortraitTableProps) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const table = useTableArt(state.config.tableSkinId);
  const n = Math.min(9, Math.max(2, state.config.maxSeats));
  const fit = useStageFit(zoneRef, minStageH(n));
  const g = useMemo(() => portraitGeometry(fit.h, n), [fit.h, n]);
  const H = g.h;
  const betDraft = useBetDraft();
  const raising = !!betDraft?.raiseOpen && betDraft.opts.isMyTurn && betDraft.opts.canRaise;
  const reduce = useReducedMotion();
  const spectator = mySeatIndex === null;
  const slots = useMemo(() => mobileLayoutFor(n, g, spectator), [n, g, spectator]);
  const lift = useStageLift(zoneRef, raising ? 'raise' : stickerOpen ? 'stickers' : croupierSpeaks ? 'croupier' : null, {
    h: (fit.w * H) / 100,
    airTop: (Math.max(0, g.table.top - SEAT_D / 2 - STAGE_AIR_TOP) * fit.w) / 100,
    topStool: ((Math.min(...slots.map(({ stool }) => stool.y)) - SEAT_D / 2) * fit.w) / 100,
  });
  const seatD = Math.round((fit.w * SEAT_D) / 100);
  const atRest = stoolWords(seatD);
  const words = stoolWords(seatD * lift.scale);
  const BOARD_GEOM = useMemo(() => boardGeom(g), [g]);
  const POT_CENTER: CenterLayout = useMemo(
    () => ({
      potChips: toStagePct(g.potPile, H),
      potPlaque: toStagePct(g.pot, H),
      potPileMax: g.potPileMax,
      refW: STAGE_REF_W,
      stageHCqw: H,
    }),
    [g, H],
  );
  const hero = mySeatIndex ?? 0;
  const bb = state.config.bigBlind;
  const live = state.street !== 'waiting' && state.street !== 'showdown';
  const settled = !live;
  const winners = state.lastHandLog?.handId === state.handId ? state.lastHandLog.winners : [];
  const fmt = (v: number) => fmtOnTable(v, bb, showBB);
  const potText = fmt(state.potTotal);
  const slotOf = useCallback((seatIndex: number) => slots[slotFor(seatIndex, hero, n)], [slots, hero, n]);
  const flightSlotOf = useCallback((seatIndex: number) => {
    const s = slotOf(seatIndex);
    return s ? toSlotLayout(s, seatIndex, H, g.betPerColumn, seatIndex === mySeatIndex ? g.heroStack : undefined) : undefined;
  }, [slotOf, H, g.betPerColumn, g.heroStack, mySeatIndex]);

  const showdown = useMemo(() => computeShowdown(state, mySeatIndex), [state, mySeatIndex]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const events = useSeatActionEvents(state, { heroPlayerId: mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null });
  // No `ownGlide` here: only the 16:9 table draws the hero's own commit glide (HeroChipBetting). On the phone the
  // own bet flies like every other one.
  const { flights, winLabels, betHold, stackHold, betChips, potPile, potSkin, removeFlight } = useChipFlights(state, events, flightSlotOf, POT_CENTER);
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
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
  const winLookOf = (playerId: string) => winners.some((w) => w.playerId === playerId)
    ? winLook(playerId === heroSeat?.playerId, state.lastHandLog?.winnerNet?.[playerId], bb) : null;
  /** The hand strength makes room for a large gain before it comes. */
  const heroHandSpot = heroSeat && winLookOf(heroSeat.playerId) === 'own' ? ' has-win' : '';
  /** A won pot joins the own pile when it lands, not when the server books it. */
  const heroStackShown = heroSeat ? stackHold[heroSeat.seatIndex] ?? heroSeat.stack : 0;
  const dealerSlot = state.dealerSeatIndex >= 0 && state.seats[state.dealerSeatIndex] ? slotOf(state.dealerSeatIndex) : undefined;

  // Sticker row: the own stool or the trigger button beside it toggles it; a tap anywhere else (also outside the
  // stage: HUD, dock) closes it without swallowing that tap, and it never picks a sticker on its way out.
  const toggleStickers = useCallback(() => onStickerOpenChange(!stickerOpen), [stickerOpen, onStickerOpenChange]);
  useEffect(() => {
    if (!stickerOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.closest('[data-sticker-zone]')) return;
      onStickerOpenChange(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [stickerOpen, onStickerOpenChange]);
  const submit = betDraft?.submit;
  const onFold = useCallback(() => !!submit?.('fold'), [submit]);
  // ---- own folded pair: remembered above the layout switch (utils/heroMuck.ts) ----
  const heroFolded = heroSeat?.status === 'folded';
  const muckKey = useMemo(
    () => (heroSeat?.playerId ? { roomCode: state.roomCode, playerId: heroSeat.playerId, seatIndex: heroSeat.seatIndex, handId: state.handId } : null),
    [heroSeat?.playerId, heroSeat?.seatIndex, state.roomCode, state.handId],
  );
  keepOnlyHeroHand(muckKey);
  const muckCards = muckKey && heroFolded ? heroHandOf(muckKey) : null;
  // Mounted into a hand that is already folded (rotation, reconnect of the view): the pile lies there at once.
  const settledHand = useRef<string | null>(null);
  const firstRender = useRef(true);
  if (firstRender.current) {
    firstRender.current = false;
    if (heroFolded && muckKey && heroMuckLanded(muckKey)) settledHand.current = state.handId;
  }
  useEffect(() => {
    if (heroFolded && muckKey) markHeroMuckLanded(muckKey);
  }, [heroFolded, muckKey]);
  const muckGeom = useMemo<MuckGeom>(() => {
    const w = HERO_CARD_W * HERO_LAND.scale;
    return {
      at: cssAt(g.heroFoldLand),
      lift: { x: g.board.cx - g.heroFoldLand.x, y: g.board.cy - g.heroFoldLand.y },
      peekW: MUCK_PEEK_W,
      scale: w / MUCK_PEEK_W,
      gap: MUCK_PEEK_W + 1.4,
      rest: [
        { x: -(HERO_CARD_FAN / 2) * HERO_LAND.scale, rotate: HERO_LAND.rotate[0] },
        { x: (HERO_CARD_FAN / 2) * HERO_LAND.scale, rotate: HERO_LAND.rotate[1] },
      ],
    };
  }, [g]);
  const canDragFold = !!betDraft?.opts.isMyTurn && live && !state.isPaused;

  const t = g.table;
  const seated = state.seats.flatMap((s) => (s ? [{ s, slot: slotOf(s.seatIndex) }] : [])).filter((x) => !!x.slot);
  /** The hands that lie open: the own one on the cloth, the others in front of their stools. */
  const openHands = seated.flatMap(({ s, slot }) => {
    if (s.seatIndex === mySeatIndex) return tabledCardMask(s, state.street).some(Boolean) ? [heroShownBox(g)] : [];
    return visibleCardMask(s, false).some(Boolean) ? [shownCardsBox(slot)] : [];
  });
  let puckAt = dealerSlot?.dealer;
  if (puckAt && openHands.length > 0) {
    const others = seated.filter(({ s }) => s.seatIndex !== mySeatIndex);
    puckAt = puckSpot(puckAt, PUCK_D + PUCK_AIR, [
      ...openHands,
      ...others.flatMap(({ s, slot }) => (s.hasCards && s.status !== 'folded' ? [oppCardsBox(slot)] : [])),
      ...seated.map(({ slot }) => seatBox(slot)),
      ...others.flatMap(({ s, slot }) => {
        const { at, side } = winLabelAt(slot);
        const { top, bottom } = winLabelRange(slot);
        return side === 'under-hand' && winners.some((w) => w.playerId === s.playerId) ? [{ left: at.x - (slot.stool.x < 50 ? 0 : WIN_LABEL_W), right: at.x + (slot.stool.x < 50 ? WIN_LABEL_W : 0), top, bottom }] : [];
      }),
      ...(g.heroStack ? [heroStackBox(g.heroStack)] : []),
      boardBox(g),
      potBox(g),
    ], (at) => puckOnFelt(g, { dealer: at }, PUCK_AIR / 2));
  }

  return (
    <HandHighlightProvider>
    <WinOrder value={showdown.order}>
      <div className="m-stage-fit" ref={zoneRef}>
      <div
        className={`kyoto-stage is-portrait${g.roomy ? ' is-roomy' : ''}`}
        ref={stageRef}
        data-qa="portrait-table"
        data-seat-lines={words.lines ?? undefined}
        style={{
          width: `${fit.w}px`,
          height: `${(fit.w * H) / 100}px`,
          ...lift.style,
          ['--s' as string]: `${fit.w / STAGE_REF_W}px`,
          ['--type' as string]: Math.max(1, fit.w / PHONE_STAGE_W),
          ['--seat-d' as string]: `${seatD}px`,
          ['--seat-type' as string]: `${(seatD * WORDS_SHARE).toFixed(2)}px`,
          ['--words-lift' as string]: words.lift.toFixed(4),
          ['--words-rest' as string]: atRest.lines === 3 ? atRest.lift.toFixed(4) : 1,
          ['--name-room' as string]: `${(words.room / lift.scale / words.lift).toFixed(1)}px`,
          ['--name-room-between' as string]: `${(words.roomBetween / lift.scale / words.lift).toFixed(1)}px`,
          // Whole-pixel size and fan of the small opponent card backs: no subpixel shimmer.
          ['--opp-w' as string]: `${Math.round((fit.w * (g.roomy ? ROOMY_CARD_W : OPP_CARD_W)) / 100)}px`,
          ['--opp-fan' as string]: `${Math.round((fit.w * (g.roomy ? ROOMY_CARD_FAN : OPP_CARD_FAN)) / 100)}px`,
          ['--opp-show' as string]: g.roomy ? ROOMY_SHOW.scale : OPP_SHOW.scale,
        }}
      >
        {/* The desktop table on its long axis: upper cap, straight run (as long as the oval needs), lower cap */}
        <div
          className={`m-table${state.config.tableSkinId ? ' has-skin' : ''}`}
          style={{
            left: `${t.left}cqw`,
            top: `${t.top}cqw`,
            width: `${t.right - t.left}cqw`,
            height: `${t.bottom - t.top}cqw`,
            borderRadius: `${TABLE_CORNER.rx}cqw`,
          }}
          aria-hidden
        >
          <img className="m-table-piece is-mid" src={table.art.mid} onError={table.onError} alt="" draggable={false} style={{ top: `calc(${TABLE_CORNER.ry}cqw - 2px)`, height: `calc(${t.bottom - t.top - 2 * TABLE_CORNER.ry}cqw + 4px)` }} />
          <img className="m-table-piece is-top" src={table.art.top} onError={table.onError} alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
          <img className="m-table-piece is-bottom" src={table.art.bottom} onError={table.onError} alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
        </div>

        <BoardSlots
          board={state.board}
          handId={state.handId}
          lookOf={lookOf}
          rabbitCards={state.rabbitHuntCards ?? []}
          canReveal={canRevealBoard}
          onReveal={onRevealBoard}
          geom={BOARD_GEOM}
          dealLead={boardLead}
        />

        <WinningHandName
          handId={state.handId}
          board={state.board}
          showdown={showdown}
          stageW={fit.w}
          size={Math.max(15, (fit.w * 16) / PHONE_STAGE_W)}
          geom={g.board}
          cloth={{ from: t.left + 9, to: t.right - 9 }}
          cards={seated.flatMap(({ s, slot }) => [seatBox(slot), ...(s.seatIndex !== mySeatIndex && visibleCardMask(s, false).some(Boolean) ? [shownCardsBox(slot)] : [])])}
          chips={puckAt ? [boxAt(puckAt.x, puckAt.y, PUCK_D + 2 * PUCK_AIR, PUCK_D + 2 * PUCK_AIR)] : []}
        />

        {/* Pot: the amount right below the board; the collected chips lie on the cloth at their own anchor, exactly
            where every sweep lands */}
        {potPile.length > 0 && (
          <div className="pt-at kyoto-z-pot" style={cssAt(g.potPile)} data-qa="pot-pile">
            <ChipStack variant="centerPot" columns={potPile} skin={potSkin} />
          </div>
        )}
        <div className="pt-at kyoto-z-pot-amount" style={cssAt(g.pot)}>
          <AnimatePresence>
            {state.potTotal > 0 && (
              <motion.div className="m-pot-fade" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: DUR.leave } }} transition={{ duration: DUR.enter }}>
                <div className="m-pot" style={{ '--digits': numberEm(potText), '--letters': potWord(state.sidePots).length * 0.56 } as CSSProperties} data-qa="pot">
                  <span className="m-pot-label">{potWord(state.sidePots)}</span>
                  <span className="m-pot-value tabular-nums">
                    <AmountText text={potText} />
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {Array.from({ length: n }, (_, seatIndex) => {
          const slot = slotOf(seatIndex);
          if (!slot) return null;
          const seat = state.seats[seatIndex] ?? null;
          if (!seat) {
            return (
              <div className="pt-at kyoto-z-stool" key={`empty-${seatIndex}`} style={cssAt(slot.stool)}>
                <EmptySeat seatIndex={seatIndex} canSit={mySeatIndex === null && !!onEmptySeat} onSit={(i) => onEmptySeat?.(i)} onInvite={onInvite} />
              </div>
            );
          }
          const isMe = seat.seatIndex === mySeatIndex;
          const look = winLookOf(seat.playerId);
          const isActive = state.activeSeatIndex === seat.seatIndex;
          const label = winLabels.find((l) => l.playerId === seat.playerId);
          const winAt = winLabelAt(slot);
          const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
          const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
          return (
            <div key={seat.playerId || `seat-${seatIndex}`}>
              {!isMe && (
                <PortraitOppCards seat={seat} at={slot.cards} shownAt={slot.shown} mask={visibleCardMask(seat, false)} lookOf={lookOf} handId={state.handId} g={g} order={dealOrder(state.seats, state.dealerSeatIndex, seat.seatIndex)} lead={dealLead} />
              )}

              <div
                className={`pt-at kyoto-z-stool ${isMe ? 'kyoto-hero-anchor' : ''}`}
                style={cssAt(slot.stool)}
                data-tomato-seat={seat.seatIndex}
                data-sticker-zone={isMe ? '' : undefined}
              >
                <Seat
                  seat={seat}
                  isMe={isMe}
                  isActive={isActive}
                  win={look}
                  stack={stackHold[seat.seatIndex]}
                  deadlineTs={isActive ? state.turnDeadlineTs : null}
                  timerSec={state.turnTotalSec ?? state.config.turnTimerSec}
                  bigBlind={bb}
                  showBB={showBB}
                  onOwnClick={emojiMuted ? noop : toggleStickers}
                  stickerOpen={isMe && stickerOpen}
                  fx={fx}
                  handOver={handOver}
                  onTakeOver={
                    mySeatIndex === null && seat.isBot && !seat.reservedForPlayerId && state.config.mode !== 'competitive'
                      ? () => onEmptySeat?.(seat.seatIndex)
                      : undefined
                  }
                />
              </div>

              {/* Always above the stool (top rail included): a callout never lies on card backs. The hero's own
                  callout sits left of the stool, right above the hand strength. */}
              <div className={`pt-at kyoto-z-callout ${isMe ? 'm-callout-side' : slot.stool.x < 20 ? 'm-callout-in-right' : slot.stool.x > 80 ? 'm-callout-in-left' : ''}`} style={cssAt(slot.stool)}>
                <SeatActionCallout seatIndex={seat.seatIndex} handId={state.handId} events={fx} bet={shownBet} fmt={fmt} />
                {(isMe || winAt.side === 'above') && (
                  <div className={`kyoto-win-at is-${isMe ? 'own' : 'above'}`}>
                    <WinPlus text={label ? fmt(label.net) : null} look={look ?? 'other'} />
                  </div>
                )}
              </div>
              {!isMe && winAt.side !== 'above' && (
                <div className="pt-at kyoto-z-callout" style={cssAt(winAt.at)}>
                  <div className={`kyoto-win-at is-${winAt.side}${winAt.at.x > 50 ? ' grows-left' : ''}`}>
                    <WinPlus text={label ? fmt(label.net) : null} />
                  </div>
                </div>
              )}

              {tomatoTargeting && !isMe && (
                <div className="pt-at kyoto-z-tomato-target" style={cssAt(slot.stool)}>
                  <button
                    type="button"
                    className="kyoto-tomato-target m-tomato-target"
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

              {shownBet > 0 && (
                <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={cssAt(betChipsAt(slot))} data-bet-seat={seat.seatIndex}>
                  <div className="m-bet" data-qa="bet">
                    <ChipStack variant="streetBet" columns={pileColumns(betChips(seat.seatIndex, shownBet), { columns: 2, perColumn: g.betPerColumn }, betSeed(seat.seatIndex))} skin={seat.chips} />
                    <BetTag who={seat.name} text={fmt(shownBet)} />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* The own stack on the cloth, as on the desktop: chips leave from here and a won pot lands here */}
        {heroSeat && g.heroStack && heroStackShown > 0 && (
          <div className={`pt-at kyoto-z-stack${heroFolded ? ' is-folded' : ''}`} style={cssAt(g.heroStack)} data-qa="hero-stack">
            <ChipStack variant="playerStack" columns={buildStackPile(heroStackShown, tableChips(state.config.smallBlind, bb), heroSeat.seatIndex)} skin={heroSeat.chips} />
          </div>
        )}

        {/* Hero: big hole cards bottom centre (touch drag up to fold, 3D fold onto the felt) */}
        {heroSeat && threeCards && (
          <div className="pt-at kyoto-z-hero-cards" style={cssAt(g.hero.cards)}>
            <ThreeCards
              hand={threeCards}
              seat={heroSeat}
              handId={state.handId}
              width={HERO_CARD_W}
              step={HERO_THREE_STEP}
              pairStep={HERO_CARD_FAN}
              dealFrom={{ x: g.board.cx - g.hero.cards.x, y: g.board.cy - g.hero.cards.y }}
              deckScale={OPP_CARD_W / HERO_CARD_W}
              order={dealOrder(state.seats, state.dealerSeatIndex, heroSeat.seatIndex)}
              dealLead={dealLead}
            />
          </div>
        )}
        {heroSeat && !threeCards && (
          <MobileHeroCards
            g={g}
            seat={heroSeat}
            handId={state.handId}
            lookOf={lookOf}
            canDragFold={canDragFold}
            onFold={onFold}
            tabled={tabledCardMask(heroSeat, state.street)}
            dealOrder={dealOrder(state.seats, state.dealerSeatIndex, heroSeat.seatIndex)}
            dealLead={dealLead}
            live={live}
            turnKey={`${state.handId}:${state.actionSeq}`}
            muckKey={muckKey}
          />
        )}
        {/* Own folded pair: small and face down in its free zone; a tap turns it over for the hero alone */}
        {heroSeat && heroFolded && muckCards && (
          <MuckPeek
            key={`muck-${state.handId}`}
            cards={muckCards}
            settled={settledHand.current === state.handId || !!reduce}
            appearDelay={HERO_THROW_S - 0.04}
            geom={muckGeom}
          />
        )}

        {/* Stickers: the trigger right of the own stool; the row itself opens above the dock (MobileStickerRow).
            With stickers switched off there is nothing to send. */}
        {heroSeat && !spectator && !emojiMuted && (
          <div className="pt-at m-z-sticker-btn" style={cssAt(g.stickerBtn)}>
            <MobileStickerTrigger open={stickerOpen} onOpenChange={onStickerOpenChange} row={stickerRow} />
          </div>
        )}
        {heroSeat && <span className="pt-at m-sticker-land" style={cssAt(g.heroSticker)} data-sticker-land aria-hidden />}

        {puckAt && <DealerPuck x={puckAt.x} y={puckAt.y} />}

        <ChipFlightLayer flights={flights} onDone={removeFlight} stageHCqw={H} />

        {!emojiMuted &&
          emojiEvents.map((ev) => {
            const slot = slotOf(ev.seatIndex);
            const def = stickerById(ev.emojiId);
            if (!slot || !def || state.seats[ev.seatIndex]?.playerId !== ev.playerId) return null;
            return (
              <MobileStickerBubble
                key={ev.key}
                sticker={def}
                at={cssAt(ev.seatIndex === mySeatIndex ? g.heroSticker : stickerSpot(slot.stool))}
                sent={ev.seatIndex === mySeatIndex ? sentSticker : null}
              />
            );
          })}

        {!emojiMuted && tomatoEvents && tomatoEvents.length > 0 && (
          <TomatoThrowOverlay
            events={tomatoEvents}
            stageRef={stageRef}
            stoolOf={(i) => {
              const s = slotOf(i);
              return s ? toStagePct(s.stool, H) : undefined;
            }}
            stoolSize={SEAT_D}
            sound={tomatoSound}
          />
        )}

        {heroCaption && heroSeat && (
          <div className="pt-at kyoto-z-hand" style={cssAt(g.heroHand)}>
            <div className={`m-hand${heroHandSpot}`}>{heroCaption}</div>
          </div>
        )}

        {overlay && (
          <div className="m-overlay" style={cssAt({ x: g.board.cx, y: g.board.cy })}>
            {overlay}
          </div>
        )}
      </div>
      </div>
    </WinOrder>
    </HandHighlightProvider>
  );
}
