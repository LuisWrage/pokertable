import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { CardCode, PublicSeatState, PublicTableState } from '../../types/protocol';
import emojis from '../../config/emojis.json';
import {
  HERO_CARD_FAN,
  CARD_RATIO,
  HERO_CARD_W,
  MIN_STAGE_H,
  OPP_CARD_FAN,
  OPP_CARD_W,
  SEAT_D,
  TABLE_CORNER,
  cssAt,
  stickerWingAnchor,
  mobileLayoutFor,
  portraitGeometry,
  toStagePct,
  type MPt,
  type MobileSlot,
  type PortraitGeometry,
} from '../../config/mobileSeatAnchors';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { EmojiEvent, TomatoEvent } from '../../hooks/useRoomConnection';
import { useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useDealLedger } from '../../utils/dealLedger';
import Sticker from '../common/Sticker';
import { fmtAmount } from '../common/format';
import { tabledCardMask, visibleCardMask } from '../common/game';
import BetTag, { AmountText } from '../table/BetTag';
import BoardSlots, { type BoardGeom } from '../table/BoardSlots';
import ChipFlightLayer, { EASE_GLIDE, WIN_LABEL_MS, boardBoxOf, useChipFlights } from '../table/ChipFlightLayer';
import ChipStack from '../table/ChipStack';
import { HandHighlightProvider } from '../table/handHighlightContext';
import type { CenterLayout, SlotLayout } from '../table/layout';
import { slotFor } from '../table/layout';
import PtCard, { type CardLook } from '../table/PtCard';
import Seat from '../table/Seat';
import SeatActionCallout from '../table/SeatActionCallout';
import { computeShowdown, lookFor } from '../table/showdown';
import TomatoThrowOverlay from '../table/TomatoThrowOverlay';
import WinPlus from '../table/WinPlus';
import MobileHeroCards, { HERO_LAND, HERO_THROW_S } from './MobileHeroCards';
import MuckPeek, { type MuckGeom } from '../table/MuckPeek';
import { heroHandOf, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded } from '../../utils/heroMuck';

/** Width of one card of the hero's private fold peek (cqw of the portrait stage). */
const MUCK_PEEK_W = 19;
import MobileStickerTray, { MobileStickerTrigger } from './MobileStickerTray';
import '../../styles/table.css';
import '../../styles/kyoto-polish.css';
import '../../styles/kyoto-tomato.css';
import '../../styles/kyoto-rabbit.css';
import '../../styles/kyoto-callouts.css';

export interface MobilePortraitTableProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  onEmptySeat: (seatIndex: number) => void;
  stickerOpen: boolean;
  onStickerOpenChange: (open: boolean) => void;
  onStickerPick: (emojiId: string) => void;
  stickerCooling: boolean;
  /** Table overlay between hands: the "Hand starten" button or one short waiting line on the free cloth. */
  overlay?: ReactNode;
  /** Hand readout below the hero cards. */
  heroCaption?: ReactNode;
  onInvite?: () => void;
  tomatoEvents?: TomatoEvent[];
  tomatoSound?: boolean;
  tomatoTargeting?: boolean;
  onTomatoTarget?: (seatIndex: number) => void;
  canRevealBoard?: boolean;
  onRevealBoard?: () => void;
}

const NO_FX: SeatActionEvent[] = [];
/** Forward pitch (cqw) of an opponent's shown hand toward the board. */
/** Widest stage (px): phones use their full width; a tablet upright keeps the phone proportions, a little larger. */
const MAX_STAGE_W = 460;

/** Board geometry for BoardSlots in the portrait stage (deck above the board). */
function boardGeom(g: PortraitGeometry): BoardGeom {
  return {
    centerX: g.board.cx,
    centerY: (g.board.cy / g.h) * 100,
    cardWidthPct: g.board.cardW,
    gapPct: g.board.gap,
    dealFrom: (i) => ({ x: -(i - 2) * (g.board.cardW + g.board.gap), y: -16 }),
  };
}

/** A sent sticker shows above the sender's stool, clear of name, stack and timer (the stool keeps its text). */
const stickerSpot = (stool: { x: number; y: number }) => ({ x: stool.x, y: stool.y - SEAT_D / 2 - 2.7 });

/** Stage-% slot for the shared chip flight rules (stack = stool: portrait draws no personal stacks). */
function toSlotLayout(s: MobileSlot, seatIndex: number, h: number): SlotLayout {
  const stool = toStagePct(s.stool, h);
  // Own chips leave and arrive right above the own hole cards: a call or a won pot never slides across them.
  const own = s.clock === 6 ? toStagePct({ x: s.cards.x, y: s.cards.y - (HERO_CARD_W * CARD_RATIO) / 2 - 2.6 }, h) : null;
  return {
    seatIndex,
    angleDeg: 0,
    stool,
    cards: toStagePct(s.cards, h),
    betChips: toStagePct(s.bet, h),
    stackChips: own ?? stool,
    dealerButton: toStagePct(s.dealer, h),
    emojiBubble: stool,
  };
}

/**
 * Stage size from the table zone: full width up to 424px; a zone shorter than the layout needs narrows the stage
 * (keeps every anchor in proportion). Returns the stage width (px) and its height in cqw.
 */
function useStageFit(zoneRef: RefObject<HTMLDivElement | null>): { w: number; h: number; side: number } {
  const [fit, setFit] = useState({ w: 390, h: 187, side: 0 });
  useLayoutEffect(() => {
    const el = zoneRef.current;
    if (!el) return;
    const measure = () => {
      const zw = el.clientWidth;
      const zh = el.clientHeight;
      if (zw <= 0 || zh <= 0) return;
      const w = Math.min(zw, MAX_STAGE_W, (zh * 100) / MIN_STAGE_H);
      const h = Math.max(MIN_STAGE_H, (zh / w) * 100);
      // Floor left and right of the stage (the stage is narrower than the zone on short phones).
      const side = Math.max(0, (zw - w) / 2);
      setFit((cur) => (Math.abs(cur.w - w) < 0.5 && Math.abs(cur.h - h) < 0.05 && Math.abs(cur.side - side) < 0.5 ? cur : { w, h, side }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoneRef]);
  return fit;
}

/** Small opponent card backs (or the shown faces at showdown, a little larger). */
function OppCards({ seat, at, shownAt, mask, lookOf, handId, g }: {
  seat: PublicSeatState;
  at: MPt;
  /** Where the hand lies once it is shown (geometry: clear of every other shown hand and of the board). */
  shownAt?: MPt;
  mask: boolean[];
  lookOf: (code: CardCode) => CardLook;
  handId: string;
  g: PortraitGeometry;
}) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const folded = seat.status === 'folded';
  const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
  const shown = mask.some(Boolean);
  // Same event keys as the landscape table (HoleCards): one deal per hand, seat and card.
  const dealFresh = [0, 1].map((i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`)).some(Boolean);
  const toCentre = { x: (g.pot.x - at.x) * 0.25, y: (g.board.cy - at.y) * 0.25 };
  // Shown hands get a short forward pitch onto the felt (toward the board, clear of the stool) while they turn.
  const to = shownAt ?? at;
  const throwTo = { '--tx': `${to.x - at.x}cqw`, '--ty': `${to.y - at.y}cqw` } as CSSProperties;
  return (
    <div className={`pt-at ${shown ? 'kyoto-z-shown' : 'kyoto-z-cards'}`} style={{ ...cssAt(at), ...throwTo }}>
      <AnimatePresence>
        {hasCards && !folded && (
          <motion.div
            key={`seat-${seat.seatIndex}-hole-${handId}`}
            className={`m-opp-cards ${shown ? 'is-shown' : ''}`}
            data-qa="opp-cards"
            initial={!dealFresh ? false : reduce ? { opacity: 0 } : { opacity: 0, x: `${toCentre.x}cqw`, y: `${toCentre.y}cqw` }}
            animate={{ opacity: 1, x: '0cqw', y: '0cqw' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: `${toCentre.x}cqw`, y: `${toCentre.y}cqw`, rotate: 12 }}
            transition={{ duration: 0.32, ease: EASE_GLIDE }}
          >
            {[0, 1].map((i) => {
              const code = mask[i] ? seat.holeCards?.[i] ?? null : null;
              return (
                <div key={`seat-${seat.seatIndex}-hole-${i}`} className="m-opp-card" style={{ '--i': i - 0.5 } as CSSProperties}>
                  <PtCard code={code} look={code ? lookOf(code) : 'normal'} flipDelay={0.06 + i * 0.07} mini instant={!isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}:${code ?? 'back'}`)} />
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Portrait phone table: the desktop table turned on its long axis. Same Hinoki rail, padded edge, Aizome cloth and
 * betting line (cut from the desktop raster), the same round stools with timer ring and seconds, the same cards,
 * chips and dealer puck; only the anchors differ (src/config/mobileSeatAnchors.ts): the hero bottom centre with
 * the big hole cards in front, up to 8 opponents along the contour. Text, cards and light stay upright.
 */
export default function MobilePortraitTable({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onEmptySeat,
  stickerOpen, onStickerOpenChange, onStickerPick, stickerCooling, overlay, heroCaption, onInvite,
  tomatoEvents, tomatoSound = true, tomatoTargeting = false, onTomatoTarget, canRevealBoard = false, onRevealBoard,
}: MobilePortraitTableProps) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fit = useStageFit(zoneRef);
  const g = useMemo(() => portraitGeometry(fit.h), [fit.h]);
  const H = g.h;
  const betDraft = useBetDraft();
  const reduce = useReducedMotion();
  const emblem = useRasterAsset('emblem');
  const n = Math.min(9, Math.max(2, state.config.maxSeats));
  const spectator = mySeatIndex === null;
  const slots = useMemo(() => mobileLayoutFor(n, g, spectator), [n, g, spectator]);
  const BOARD_GEOM = useMemo(() => boardGeom(g), [g]);
  const POT_CENTER: CenterLayout = useMemo(
    () => ({
      potChips: toStagePct({ x: g.pot.x - 12, y: g.pot.y }, H),
      potPlaque: toStagePct(g.pot, H),
      boardBox: boardBoxOf(BOARD_GEOM, H),
      winFadeFrom: 0.56,
      stageHCqw: H,
    }),
    [g, H, BOARD_GEOM],
  );
  const hero = mySeatIndex ?? 0;
  const bb = state.config.bigBlind;
  const live = state.street !== 'waiting' && state.street !== 'showdown';
  const settled = !live;
  const winners = settled && state.lastHandLog?.handId === state.handId ? state.lastHandLog.winners : [];
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const slotOf = useCallback((seatIndex: number) => slots[slotFor(seatIndex, hero, n)], [slots, hero, n]);
  const flightSlotOf = useCallback((seatIndex: number) => {
    const s = slotOf(seatIndex);
    return s ? toSlotLayout(s, seatIndex, H) : undefined;
  }, [slotOf, H]);

  const showdown = useMemo(() => computeShowdown(state, mySeatIndex), [state, mySeatIndex]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const { events } = useSeatActionEvents(state, { heroPlayerId: mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null });
  const { flights, winLabels, betHold, potShown, removeFlight } = useChipFlights(state, events, flightSlotOf, POT_CENTER, betDraft?.ownGlideRef);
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
  const heroWinLabel = mySeatIndex !== null ? winLabels.find((l) => l.playerId === state.seats[mySeatIndex]?.playerId) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
  const dealerSlot = state.dealerSeatIndex >= 0 && state.seats[state.dealerSeatIndex] ? slotOf(state.dealerSeatIndex) : undefined;

  // Sticker tray: the own stool or the trigger button beside it toggles it; a tap anywhere else (also outside the
  // stage: HUD, dock) closes it without swallowing that tap, and it never picks a sticker on its way out.
  const toggleStickers = useCallback(() => onStickerOpenChange(!stickerOpen), [stickerOpen, onStickerOpenChange]);
  const closeStickers = useCallback(() => onStickerOpenChange(false), [onStickerOpenChange]);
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
  // The own turn starts: the tray makes room for the decision (cards, bet and amount stay in view).
  const myTurn = mySeatIndex !== null && state.activeSeatIndex === mySeatIndex && live;
  useEffect(() => {
    if (myTurn) onStickerOpenChange(false);
  }, [myTurn, state.handId, onStickerOpenChange]);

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
  const sideCount = state.sidePots.length > 1 ? state.sidePots.length - 1 : 0;

  return (
    <HandHighlightProvider>
      <div className="m-stage-fit" ref={zoneRef}>
      <div
        className={`kyoto-stage is-portrait${n <= 6 ? ' is-roomy' : ''}`}
        ref={stageRef}
        data-qa="portrait-table"
        style={{
          width: `${fit.w}px`,
          height: `${(fit.w * H) / 100}px`,
          ['--s' as string]: `${fit.w / 450}px`,
          ['--seat-d' as string]: `${Math.round((fit.w * SEAT_D) / 100)}px`,
          // Whole-pixel size and fan of the small opponent card backs: no subpixel shimmer.
          ['--opp-w' as string]: `${Math.round((fit.w * OPP_CARD_W) / 100)}px`,
          ['--opp-fan' as string]: `${Math.round((fit.w * OPP_CARD_FAN) / 100)}px`,
        }}
      >
        {/* The desktop table on its long axis: upper cap, straight run (as long as the oval needs), lower cap */}
        <div
          className="m-table"
          style={{
            left: `${t.left}cqw`,
            top: `${t.top}cqw`,
            width: `${t.right - t.left}cqw`,
            height: `${t.bottom - t.top}cqw`,
            borderRadius: `${TABLE_CORNER.rx}cqw`,
          }}
          aria-hidden
        >
          <img className="m-table-piece is-mid" src="/assets/raster/table-portrait-mid.webp" alt="" draggable={false} style={{ top: `calc(${TABLE_CORNER.ry}cqw - 2px)`, height: `calc(${t.bottom - t.top - 2 * TABLE_CORNER.ry}cqw + 4px)` }} />
          <img className="m-table-piece is-top" src="/assets/raster/table-portrait-top.webp" alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
          <img className="m-table-piece is-bottom" src="/assets/raster/table-portrait-bottom.webp" alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
          <span className="m-table-light" />
          {emblem && <img className="m-table-emblem" src={emblem} alt="" draggable={false} />}
          {heroWinLabel && <span key={`rim-${heroWinLabel.id}`} className="m-table-jade" />}
        </div>

        <BoardSlots
          board={state.board}
          handId={state.handId}
          lookOf={lookOf}
          rabbitCards={state.rabbitHuntCards ?? []}
          canReveal={canRevealBoard}
          onReveal={onRevealBoard}
          geom={BOARD_GEOM}
        />

        {/* Pot: frameless "Pot 1.250" with compact chips beside it */}
        {state.potTotal > 0 && (
          <div className="pt-at kyoto-z-pot" style={cssAt(g.pot)}>
            <div className="m-pot" data-qa="pot">
              {potShown > 0 && (
                <span className="m-pot-chips">
                  <ChipStack amount={potShown} variant="centerPot" compact />
                </span>
              )}
              <span className="m-pot-label">Pot</span>
              <span className="m-pot-value tabular-nums">
                <AmountText text={fmt(state.potTotal)} />
              </span>
              {sideCount > 0 && <span className="m-pot-side">+{sideCount} Side</span>}
            </div>
          </div>
        )}

        {state.isPaused && (
          <div className="pt-at kyoto-z-win-plus" style={cssAt({ x: 50, y: g.board.cy - 15 })}>
            <div className="m-pause">Pizzapause — das Spiel ist pausiert</div>
          </div>
        )}

        {Array.from({ length: n }, (_, seatIndex) => {
          const slot = slotOf(seatIndex);
          if (!slot) return null;
          const seat = state.seats[seatIndex] ?? null;
          if (!seat) {
            const canSit = mySeatIndex === null;
            const canInvite = !canSit && !!onInvite;
            return (
              <div className="pt-at kyoto-z-stool" key={`empty-${seatIndex}`} style={cssAt(slot.stool)}>
                <button
                  type="button"
                  className={`kyoto-empty ${canSit ? 'can-sit' : 'is-quiet'}`}
                  data-qa={canSit ? 'empty-seat' : canInvite ? 'empty-seat-invite' : undefined}
                  disabled={!canSit && !canInvite}
                  onClick={() => (canSit ? onEmptySeat(seatIndex) : onInvite?.())}
                  aria-label={canSit ? `Platz ${seatIndex + 1} einnehmen` : 'Freund einladen'}
                >
                  <span className="kyoto-empty-ring" aria-hidden />
                  {canSit ? <span>Platz</span> : canInvite ? <span>Einladen</span> : null}
                </button>
              </div>
            );
          }
          const isMe = seat.seatIndex === mySeatIndex;
          const win = winners.find((w) => w.playerId === seat.playerId);
          const isActive = state.activeSeatIndex === seat.seatIndex;
          const label = winLabels.find((l) => l.playerId === seat.playerId);
          const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
          const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
          return (
            <div key={seat.playerId || `seat-${seatIndex}`}>
              {!isMe && (
                <OppCards seat={seat} at={slot.cards} shownAt={slot.shown} mask={visibleCardMask(seat, false)} lookOf={lookOf} handId={state.handId} g={g} />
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
                  isWinner={!!win}
                  deadlineTs={isActive ? state.turnDeadlineTs : null}
                  timerSec={state.config.turnTimerSec}
                  bigBlind={bb}
                  showBB={showBB}
                  onOwnClick={toggleStickers}
                  stickerOpen={isMe && stickerOpen}
                  fx={fx}
                  handOver={handOver}
                  onTakeOver={
                    mySeatIndex === null && seat.isBot && !seat.reservedForPlayerId && state.config.mode !== 'competitive'
                      ? () => onEmptySeat(seat.seatIndex)
                      : undefined
                  }
                />
              </div>

              {/* Always above the stool (top rail included): a callout never lies on card backs. The hero's own
                  callout sits left of the stool, right above the hand strength. */}
              <div className={`pt-at kyoto-z-callout ${isMe ? 'm-callout-side' : slot.stool.x < 20 ? 'm-callout-in-right' : slot.stool.x > 80 ? 'm-callout-in-left' : ''}`} style={cssAt(slot.stool)}>
                <SeatActionCallout seatIndex={seat.seatIndex} handId={state.handId} events={fx} />
              </div>

              {tomatoTargeting && !isMe && (
                <div className="pt-at kyoto-z-tomato-target" style={cssAt(slot.stool)}>
                  <button
                    type="button"
                    className="kyoto-tomato-target m-tomato-target"
                    data-qa="tomato-target"
                    aria-label={`Tomate auf ${seat.name} werfen`}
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
                <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={cssAt(slot.bet)}>
                  <div className="m-bet" data-qa="bet">
                    <ChipStack amount={shownBet} variant="streetBet" seatIndex={seat.seatIndex} compact />
                    <BetTag text={fmt(shownBet)} />
                  </div>
                </div>
              )}

              {label && !isMe && (
                // On the callout's line, beside the word WIN (never on it, on the stool or on the hand below).
                <div className={`pt-at kyoto-z-win m-win-at ${slot.stool.x > 80 ? 'is-in-left' : slot.stool.x < 20 ? 'is-in-right' : ''}`} style={cssAt(slot.stool)}>
                  <motion.span
                    className="kyoto-win m-win tabular-nums"
                    data-qa="win-amount"
                    initial={{ opacity: 0, y: 0 }}
                    animate={{ opacity: [0, 1, 1, 0], y: reduce ? [0, 0, 0, 0] : [3, 0, 0, 0] }}
                    transition={{ duration: WIN_LABEL_MS / 1000, times: [0, 0.3, 0.82, 1], ease: EASE_GLIDE }}
                  >
                    +<AmountText text={fmt(label.net)} />
                  </motion.span>
                </div>
              )}
            </div>
          );
        })}

        {/* Hero: big hole cards bottom centre (touch drag up to fold, 3D fold onto the felt) */}
        {heroSeat && (
          <MobileHeroCards
            g={g}
            seat={heroSeat}
            handId={state.handId}
            lookOf={lookOf}
            canDragFold={canDragFold}
            onFold={onFold}
            tabled={tabledCardMask(heroSeat, state.street)}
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

        {/* Sticker trigger: a 44px button right of the own stool; the menu opens as two wings in the free flanks beside the own hole cards */}
        {heroSeat && !spectator && (
          <div className="pt-at m-z-sticker-btn" style={cssAt(g.stickerBtn)}>
            <MobileStickerTrigger open={stickerOpen} onToggle={toggleStickers} />
          </div>
        )}
        {heroSeat && stickerOpen && (
          <MobileStickerTray
            cooling={stickerCooling}
            onPick={onStickerPick}
            onClose={closeStickers}
            left={cssAt(stickerWingAnchor(g, 'left', fit.w, fit.side))}
            right={cssAt(stickerWingAnchor(g, 'right', fit.w, fit.side))}
          />
        )}

        {dealerSlot && (
          <motion.img
            className="kyoto-dealer-puck kyoto-z-puck m-puck"
            data-qa="dealer-puck"
            src="/assets/chips/dealer-puck.webp"
            alt="Dealer"
            draggable={false}
            initial={false}
            animate={{ left: `${dealerSlot.dealer.x}cqw`, top: `${dealerSlot.dealer.y}cqw` }}
            transition={{ type: 'spring', stiffness: 150, damping: 20 }}
          />
        )}

        <ChipFlightLayer flights={flights} onDone={removeFlight} stageHCqw={H} />

        {heroWinLabel && (
          <div className="pt-at kyoto-z-win-plus" key={`plus-${heroWinLabel.id}`} style={cssAt(g.heroWinPlus)}>
            <WinPlus text={fmt(heroWinLabel.net)} />
          </div>
        )}

        {!emojiMuted &&
          emojiEvents.map((ev) => {
            const slot = slotOf(ev.seatIndex);
            const def = emojis.find((e) => e.id === ev.emojiId);
            if (!slot || !def || state.seats[ev.seatIndex]?.playerId !== ev.playerId) return null;
            return (
              <div
                key={ev.key}
                className="kyoto-emoji m-emoji"
                data-qa="sticker-bubble"
                style={cssAt(ev.seatIndex === mySeatIndex ? g.heroSticker : stickerSpot(slot.stool))}
              >
                <Sticker src={def.src} fallback={def.src} label={def.label} />
              </div>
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
            sound={tomatoSound}
          />
        )}

        {heroCaption && heroSeat && (
          <div className="pt-at kyoto-z-hand" style={cssAt(g.heroHand)}>
            <div className="m-hand">{heroCaption}</div>
          </div>
        )}

        {overlay && (
          <div className="m-overlay" style={cssAt(g.note)}>
            {overlay}
          </div>
        )}
      </div>
      </div>
    </HandHighlightProvider>
  );
}
