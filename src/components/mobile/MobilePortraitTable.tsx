import { SeatDeck } from '../../hooks/useCardBack';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, motion, type MotionStyle } from 'framer-motion';
import type { CardCode, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { EMBLEM_SRC } from '../../../shared/config/assets';
import { CARD_FADE_S, CARD_GLIDE_EASE, CARD_THROW_EASE, CLEAR_S, DEAL_GLIDE_S, REVEAL_STAGGER_S, dealDelayS, dealOrder, useDealLead } from '../../config/cardMotion';
import { stickerById } from '../../../shared/cosmetics/loadout';
import {
  HERO_CARD_FAN,
  CARD_RATIO,
  HERO_CARD_W, HERO_THREE_STEP,
  OPP_CARD_FAN,
  OPP_CARD_W,
  OPP_SHOW,
  ROOMY_CARD_FAN,
  ROOMY_CARD_W,
  ROOMY_SHOW,
  STAGE_AIR_TOP,
  SEAT_D,
  TABLE_CORNER,
  betChipsAt,
  winLabelAt,
  cssAt,
  minStageH,
  mobileLayoutFor,
  portraitGeometry,
  toStagePct,
  type MPt,
  type MobileSlot,
  type PortraitGeometry,
} from '../../config/mobileSeatAnchors';
import type { EmojiEvent, TomatoEvent } from '../../hooks/useRoomConnection';
import { useBoardLead, useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useTableArt } from '../../hooks/useTableArt';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { shownCardKey, useDealLedger } from '../../utils/dealLedger';
import { fmtOnTable } from '../../../shared/utils/format';
import { potWord } from '../../utils/potLine';
import { tabledCardMask, visibleCardMask } from '../common/game';
import BetTag, { AmountText } from '../table/BetTag';
import BoardSlots, { type BoardGeom } from '../table/BoardSlots';
import ChipFlightLayer, { EASE_GLIDE, WIN_LABEL_MS, useChipFlights } from '../table/ChipFlightLayer';
import ChipStack from '../table/ChipStack';
import { EmptySeat } from '../table/EmptySeat';
import { HandHighlightProvider } from '../table/handHighlightContext';
import type { CenterLayout, SlotLayout } from '../table/layout';
import { slotFor } from '../table/layout';
import PtCard, { type CardLook } from '../table/PtCard';
import Seat from '../table/Seat';
import SeatActionCallout from '../table/SeatActionCallout';
import { computeShowdown, lookFor } from '../table/showdown';
import TomatoThrowOverlay from '../table/TomatoThrowOverlay';
import WinPlus from '../table/WinPlus';
import type { ThreeCardHand } from '../../hooks/useThreeCardHand';
import { holePlace } from '../table/HoleCards';
import ThreeCards from '../table/ThreeCards';
import MobileHeroCards, { HERO_LAND, HERO_THROW_S } from './MobileHeroCards';
import MuckPeek, { type MuckGeom } from '../table/MuckPeek';
import { betSeed, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import { heroHandOf, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded } from '../../utils/heroMuck';

/** Width of one card of the hero's private fold peek (cqw of the portrait stage). */
const MUCK_PEEK_W = 19;
import { MobileStickerTrigger, type StickerRowHandle } from './MobileStickerRow';
import { ROW_AIR_PX, ROW_GAP_PX, type SentSticker } from '../../utils/stickerRow';
import MobileStickerBubble from './MobileStickerBubble';
import { pauseNotice } from '../../utils/pauseNotice';

export interface MobilePortraitTableProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  onEmptySeat: (seatIndex: number) => void;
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

const NO_FX: SeatActionEvent[] = [];
/** Stage width (px) at which one chip unit (--s) is 1px. */
const STAGE_REF_W = 450;
const noop = () => {};
/** Free floor between the stage and the open amount row (px). */
const RAISE_AIR = 4;
/** Up to this stage width (px, the widest phone) type keeps its phone size; on a tablet it grows with the table. */
const PHONE_STAGE_W = 460;

/** Board geometry for BoardSlots in the portrait stage (deck above the board). */
function boardGeom(g: PortraitGeometry): BoardGeom {
  return {
    centerX: g.board.cx,
    centerY: (g.board.cy / g.h) * 100,
    cardWidthPct: g.board.cardW,
    gapPct: g.board.gap,
    dealFrom: (i) => ({ x: -(i - 2) * (g.board.cardW + g.board.gap), y: -16 }),
    drop: 13,
  };
}

/** Highest sticker centre (cqw): the status line above the stage stays free. */
const STICKER_TOP = 3.6;
/** A sent sticker shows above the sender's stool, clear of name, stack and timer (the stool keeps its text). */
const stickerSpot = (stool: { x: number; y: number }) => ({ x: stool.x, y: Math.max(STICKER_TOP, stool.y - SEAT_D / 2 - 5.8) });

/**
 * Stage-% slot for the shared chip flight rules. Opponents' chips come out from under their stool; the own chips
 * leave and return to the own stack on the cloth (roomy tables) or the spot right above the own hole cards.
 */
function toSlotLayout(s: MobileSlot, seatIndex: number, h: number, betPerColumn: number, heroStack?: MPt): SlotLayout {
  const stool = toStagePct(s.stool, h);
  const own = heroStack ? toStagePct(heroStack, h) : s.clock === 6 ? toStagePct({ x: s.cards.x, y: s.cards.y - (HERO_CARD_W * CARD_RATIO) / 2 - 2.6 }, h) : null;
  return {
    seatIndex,
    angleDeg: 0,
    stool,
    cards: toStagePct(s.cards, h),
    betChips: toStagePct(betChipsAt(s), h),
    betPerColumn,
    stackChips: own ?? stool,
    dealerButton: toStagePct(s.dealer, h),
    emojiBubble: stool,
  };
}

/**
 * Stage size from the table zone: the full width, on a phone as on a tablet; a zone shorter than the layout needs
 * narrows the stage (keeps every anchor in proportion). Returns the stage width (px) and its height in cqw.
 */
function useStageFit(zoneRef: RefObject<HTMLDivElement | null>, minH: number): { w: number; h: number; side: number } {
  const [fit, setFit] = useState({ w: 390, h: 187, side: 0 });
  useLayoutEffect(() => {
    const el = zoneRef.current;
    if (!el) return;
    const measure = () => {
      const zw = el.clientWidth;
      const zh = el.clientHeight;
      if (zw <= 0 || zh <= 0) return;
      const w = Math.min(zw, (zh * 100) / minH);
      const h = Math.max(minH, (zh / w) * 100);
      // Floor left and right of the stage (the stage is narrower than the zone on short phones).
      const side = Math.max(0, (zw - w) / 2);
      setFit((cur) => (Math.abs(cur.w - w) < 0.5 && Math.abs(cur.h - h) < 0.05 && Math.abs(cur.side - side) < 0.5 ? cur : { w, h, side }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoneRef, minH]);
  return fit;
}

/**
 * The amount row (or the sticker row, or the croupier with his note) opens above the action buttons and lies over the lower end of the table zone. The table makes room
 * with one calm transform (moved up, a little smaller) instead of being laid out again: no anchor changes, so chips
 * in flight, cards and timers keep running on their own coordinates. Returns the stage style, or undefined.
 */
function useStageLift(zoneRef: RefObject<HTMLDivElement | null>, open: 'raise' | 'stickers' | 'croupier' | null, stage: { h: number; airTop: number }): CSSProperties | undefined {
  const [measured, setNeed] = useState(0);
  const need = open === 'croupier' ? CROUPIER_ROOM : measured;
  useLayoutEffect(() => {
    const room = zoneRef.current?.closest('.m-room');
    if (open === 'stickers') {
      const row = room?.querySelector<HTMLElement>('.m-sticker-row');
      return setNeed(row ? row.offsetHeight + ROW_GAP_PX + ROW_AIR_PX : 0);
    }
    const drawer = open ? room?.querySelector<HTMLElement>('.m-raise') : null;
    const dock = room?.querySelector<HTMLElement>('.m-dock-zone');
    const actions = room?.querySelector<HTMLElement>('.m-dock .m-actions');
    if (!drawer || !dock || !actions) return setNeed(0);
    const measure = () => setNeed(Math.max(0, drawer.offsetHeight + RAISE_GAP + actions.offsetHeight + RAISE_AIR - dock.clientHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(drawer);
    ro.observe(dock);
    return () => ro.disconnect();
  }, [zoneRef, open]);
  if (need <= 0) return undefined;
  const scale = Math.min(1, (stage.h - need) / (stage.h - stage.airTop));
  return {
    transform: `translateY(${(stage.h - need - stage.h * scale).toFixed(1)}px) scale(${scale.toFixed(4)})`,
    // Undoes the scale on the sticker button, which stays a 44px target (.m-sticker-btn).
    ['--unlift' as string]: (1 / scale).toFixed(4),
  };
}
/** The croupier stands on the edge of the dock and holds his note beside him, up to three lines high (px). */
const CROUPIER_ROOM = 154;
/** Gap between the amount row and the action buttons (px, `.m-raise` in portraitDock.css). */
const RAISE_GAP = 8;

/** Small opponent card backs (or the shown faces at showdown, a little larger). */
/** A folded hand leaves for the middle: a third of the way, solid at first, gone before it reaches the board. */
const MUCK_WAY = 0.34;
const MUCK = { duration: 0.4, ease: CARD_THROW_EASE, opacity: { duration: 0.2, delay: 0.18, ease: 'easeInOut' } } as const;

function OppCards({ seat, at, shownAt, mask, lookOf, handId, g, order, lead }: {
  seat: PublicSeatState;
  at: MPt;
  /** Where the hand lies once it is shown (geometry: clear of every other shown hand and of the board). */
  shownAt?: MPt;
  mask: boolean[];
  lookOf: (code: CardCode) => CardLook;
  handId: string;
  g: PortraitGeometry;
  /** Position of this seat in the deal (0 = first card). */
  order: number;
  /** Seconds the deal waits for the cards of the last hand to leave. */
  lead: number;
}) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const folded = seat.status === 'folded';
  const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
  const shown = mask.some(Boolean);
  // Same event keys as the landscape table (HoleCards): one deal per hand, seat and card.
  const dealt = [0, 1, 2].map((i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`));
  /** Way (cqw) from the seat to the deck in the middle of the board: the deal comes from there, a fold leaves for it. */
  const toDeck = { x: g.board.cx - at.x, y: g.board.cy - at.y };
  // A fold leaves for the middle; at the end of the hand the cards fade where they lie, together with the board.
  // `custom` is read when the pair leaves, so it knows which of the two it is.
  const leave = {
    leave: (byFold: boolean) =>
      byFold && !reduce
        ? { opacity: 0, transform: `translate(${toDeck.x * MUCK_WAY}cqw, ${toDeck.y * MUCK_WAY}cqw) rotate(14deg)`, transition: MUCK }
        : { opacity: 0, transition: { duration: reduce ? 0.12 : CLEAR_S } },
  };
  // Shown hands get a short forward pitch onto the felt (toward the board, clear of the stool) while they turn.
  const to = shownAt ?? at;
  const throwTo = { '--tx': `${to.x - at.x}cqw`, '--ty': `${to.y - at.y}cqw` } as CSSProperties;
  return (
    <SeatDeck deck={seat.deck}>
    <div className={`pt-at ${shown ? 'kyoto-z-shown' : 'kyoto-z-cards'}`} style={{ ...cssAt(at), ...throwTo }} data-cards-seat={seat.seatIndex}>
      <AnimatePresence custom={folded}>
        {hasCards && !folded && (
          <motion.div
            key={`seat-${seat.seatIndex}-hole-${handId}`}
            className={`m-opp-cards ${shown ? 'is-shown' : ''}`}
            data-qa="opp-cards"
            initial={reduce && dealt.some(Boolean) ? { opacity: 0 } : false}
            animate={{ opacity: 1, transform: 'translate(0cqw, 0cqw) rotate(0deg)' }}
            variants={leave}
            exit="leave"
            transition={{ duration: 0.12 }}
          >
            {(seat.threeCards ? [0, 1, 2] : [0, 1]).map((i) => {
              const code = mask[i] ? seat.holeCards?.[i] ?? null : null;
              return (
                <motion.div
                  key={`seat-${seat.seatIndex}-hole-${i}`}
                  className="m-opp-card"
                  style={{ '--i': holePlace(i, seat.threeCards) } as MotionStyle}
                  // card by card out of the deck, on its back, like on the desktop table
                  initial={dealt[i] && !reduce ? { opacity: 0, transform: `translate(${toDeck.x}cqw, ${toDeck.y}cqw)` } : false}
                  animate={{ opacity: 1, transform: 'translate(0cqw, 0cqw)' }}
                  transition={{ duration: DEAL_GLIDE_S, delay: lead + dealDelayS(order, i), ease: CARD_GLIDE_EASE, opacity: { duration: CARD_FADE_S, delay: lead + dealDelayS(order, i) } }}
                >
                  <PtCard code={code} look={code ? lookOf(code) : 'normal'} flipDelay={0.04 + i * REVEAL_STAGGER_S} mini instant={!isFreshDeal(code ? shownCardKey(handId, seat.seatIndex, i) : `hole:${handId}:${seat.seatIndex}:${i}:back`)} />
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </SeatDeck>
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
  const lift = useStageLift(zoneRef, raising ? 'raise' : stickerOpen ? 'stickers' : croupierSpeaks ? 'croupier' : null, {
    h: (fit.w * H) / 100,
    airTop: (Math.max(0, g.table.top - SEAT_D / 2 - STAGE_AIR_TOP) * fit.w) / 100,
  });
  const reduce = useReducedMotion();
  const spectator = mySeatIndex === null;
  const slots = useMemo(() => mobileLayoutFor(n, g, spectator), [n, g, spectator]);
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
  const winners = settled && state.lastHandLog?.handId === state.handId ? state.lastHandLog.winners : [];
  const fmt = (v: number) => fmtOnTable(v, bb, showBB);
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
  const heroWinLabel = mySeatIndex !== null ? winLabels.find((l) => l.playerId === state.seats[mySeatIndex]?.playerId) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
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
  const pause = pauseNotice(state);

  const t = g.table;

  return (
    <HandHighlightProvider>
      <div className="m-stage-fit" ref={zoneRef}>
      <div
        className={`kyoto-stage is-portrait${g.roomy ? ' is-roomy' : ''}`}
        ref={stageRef}
        data-qa="portrait-table"
        style={{
          width: `${fit.w}px`,
          height: `${(fit.w * H) / 100}px`,
          ...lift,
          ['--s' as string]: `${fit.w / STAGE_REF_W}px`,
          ['--type' as string]: Math.max(1, fit.w / PHONE_STAGE_W),
          ['--seat-d' as string]: `${Math.round((fit.w * SEAT_D) / 100)}px`,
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
          <span className="m-table-light" />
          <img className="m-table-emblem" src={EMBLEM_SRC} alt="" draggable={false} />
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
          dealLead={boardLead}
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
              <motion.div className="m-pot-fade" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                <div className="m-pot" data-qa="pot">
                  <span className="m-pot-label">{potWord(state.sidePots)}</span>
                  <span className="m-pot-value tabular-nums">
                    <AmountText text={fmt(state.potTotal)} />
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* The host's break is named in the status line; only a halt that needs attention lies on the cloth. */}
        {pause?.alert && (
          <div className="pt-at kyoto-z-win-plus" style={cssAt({ x: 50, y: g.pot.y + 11 })}>
            <div className="m-pause is-alert" role="alert">{pause.text}</div>
          </div>
        )}

        {Array.from({ length: n }, (_, seatIndex) => {
          const slot = slotOf(seatIndex);
          if (!slot) return null;
          const seat = state.seats[seatIndex] ?? null;
          if (!seat) {
            return (
              <div className="pt-at kyoto-z-stool" key={`empty-${seatIndex}`} style={cssAt(slot.stool)}>
                <EmptySeat seatIndex={seatIndex} canSit={mySeatIndex === null} onSit={onEmptySeat} onInvite={onInvite} />
              </div>
            );
          }
          const isMe = seat.seatIndex === mySeatIndex;
          const win = winners.find((w) => w.playerId === seat.playerId);
          const isActive = state.activeSeatIndex === seat.seatIndex;
          const label = winLabels.find((l) => l.playerId === seat.playerId);
          const winAt = winLabelAt(slot);
          const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
          const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
          return (
            <div key={seat.playerId || `seat-${seatIndex}`}>
              {!isMe && (
                <OppCards seat={seat} at={slot.cards} shownAt={slot.shown} mask={visibleCardMask(seat, false)} lookOf={lookOf} handId={state.handId} g={g} order={dealOrder(state.seats, state.dealerSeatIndex, seat.seatIndex)} lead={dealLead} />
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
                  onOwnClick={emojiMuted ? noop : toggleStickers}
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
                <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={cssAt(betChipsAt(slot))} data-bet-seat={seat.seatIndex}>
                  <div className="m-bet" data-qa="bet">
                    <ChipStack variant="streetBet" columns={pileColumns(betChips(seat.seatIndex, shownBet), { columns: 2, perColumn: g.betPerColumn }, betSeed(seat.seatIndex))} skin={seat.chips} />
                    <BetTag text={fmt(shownBet)} />
                  </div>
                </div>
              )}

              {label && !isMe && (
                <div className={`pt-at kyoto-z-win m-win-at is-${winAt.side}`} style={cssAt(winAt.at)}>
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

        {/* The own stack on the cloth, as on the desktop: chips leave from here and a won pot lands here */}
        {heroSeat && g.heroStack && heroStackShown > 0 && (
          <div className="pt-at kyoto-z-stack" style={cssAt(g.heroStack)} data-qa="hero-stack">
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
