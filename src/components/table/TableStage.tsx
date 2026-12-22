import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode, PublicTableState } from '../../types/protocol';
import { stickerById } from '../../cosmetics/loadout';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { EmojiEvent, TomatoEvent } from '../../hooks/useRoomConnection';
import Sticker from '../common/Sticker';
import { fmtAmount } from '../common/format';
import { tabledCardMask, visibleCardMask } from '../common/game';
import '../../styles/table.css';
import '../../styles/kyoto-polish.css';
import BetTag, { AmountText } from './BetTag';
import BoardSlots from './BoardSlots';
import { useDealLead } from '../../config/cardMotion';
import { useBoardLead, useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { betSeed, buildHeroRow, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import ChipFlightLayer, { EASE_GLIDE, WIN_LABEL_MS, betPileMax, useChipFlights } from './ChipFlightLayer';
import ChipStack, { TableChipSkin } from './ChipStack';
import { HandHighlightProvider } from './handHighlightContext';
import HeroChipBetting from './HeroChipBetting';
import HeroStickerCircles, { useStickerHoverIntent } from './HeroStickerCircles';
import { useBetDraft } from '../../hooks/useBetDraft';
import HoleCards, { HOLE_GEOMETRY, type FoldDrag } from './HoleCards';
import TableShowCards from './TableShowCards';
import MuckPeek from './MuckPeek';
import { pauseNotice } from '../../utils/pauseNotice';
import { heroHandOf, heroMuckKey, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded, rememberHeroHand } from '../../utils/heroMuck';
import { nextMuckedHand, shouldShowMuck, type MuckedHand } from '../../utils/dragFold';
import WinPlus from './WinPlus';
import TomatoThrowOverlay from './TomatoThrowOverlay';
import { COMMUNITY, FOLD_HINT, OVERLAY_ANCHOR, TABLE_FRAME, TOMATO_BUTTON, WIN_PLUS, centerFor, layoutFor, offsetCqw, slotFor } from './layout';
import '../../styles/kyoto-tomato.css';
import '../../styles/kyoto-rabbit.css';
import '../../styles/kyoto-callouts.css';
import PotCluster from './PotCluster';
import Seat from './Seat';
import SeatActionCallout from './SeatActionCallout';
import SeatFloorLight from './SeatFloorLight';
import { computeShowdown, lookFor } from './showdown';

/**
 * Text area of a seat's action callout. Own seat: right of the stool (the hand strength lies left of it). Top-centre
 * seat: right of the stool (the status line lies above). Bottom row: below the stool, on the dark floor (above lie
 * the bright rail and that seat's cards). Everyone else: above the stool.
 */
export function calloutSide(stool: { x: number; y: number }, isMe: boolean): 'above' | 'below' | 'right' {
  if (isMe) return 'right';
  if (stool.y < 16 && Math.abs(stool.x - 50) < 6) return 'right';
  if (stool.y > 62) return 'below';
  return 'above';
}

export /** Stage narrower than this (phone landscape): 3 hero columns so every hit target keeps its width. */
const COMPACT_STAGE_PX = 760;

function useStageWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [w, setW] = useState(1440);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) setW(e.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

interface TableStageProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  onEmptySeat: (seatIndex: number) => void;
  /** Hero sticker circles next to the hero's own name circle (hover / tap). */
  stickerOpen: boolean;
  onStickerOpenChange: (open: boolean) => void;
  onStickerPick: (emojiId: string) => void;
  stickerCooling: boolean;
  overlay?: ReactNode;
  /** Hero micro bar (hand readout), directly below the hero's hole cards while the hero is seated. */
  heroCaption?: ReactNode;
  /** Post-hand "Zeigen" menu: right of the hero's stool (mirrors the post-hand row on the left), outside the sticker orbit. */
  heroOverlay?: ReactNode;
  /** Click on an empty-seat medallion while the hero is already seated. */
  onInvite?: () => void;
  /** "− Betrag +" staging bar, placed directly above the hero's staged chip pile. */
  heroStagingBar?: ReactNode;
  /** Tomato throws to play (every client). Hidden while stickers / effects are muted. */
  tomatoEvents?: TomatoEvent[];
  /** Sound on for the throw + splat. */
  tomatoSound?: boolean;
  /** Hero is choosing a tomato target: every other occupied stool becomes a target. */
  tomatoTargeting?: boolean;
  onTomatoTarget?: (seatIndex: number) => void;
  /** "Tomate werfen" button, left of the hero's stool. */
  tomatoButton?: ReactNode;
  /**
   * Dealer only, post-hand window of a hand that ended before the river: the missing board slots show
   * clickable face-down cards ("Letzte Karten aufdecken"), see BoardSlots.
   */
  canRevealBoard?: boolean;
  onRevealBoard?: () => void;
}

const pct = (n: number) => `${n}%`;
const NO_FX: SeatActionEvent[] = [];
const at = (p: { x: number; y: number }): CSSProperties => ({ left: pct(p.x), top: pct(p.y) });

export default function TableStage({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onEmptySeat, overlay,
  stickerOpen, onStickerOpenChange, onStickerPick, stickerCooling,
  heroCaption, heroOverlay, onInvite, heroStagingBar,
  tomatoEvents, tomatoSound = true, tomatoTargeting = false, onTomatoTarget, tomatoButton,
  canRevealBoard = false, onRevealBoard,
}: TableStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const betDraft = useBetDraft();
  const reduce = useReducedMotion();
  const tableImg = useRasterAsset('table');
  const emblem = useRasterAsset('emblem');
  const n = Math.min(9, Math.max(2, state.config.maxSeats));
  const slots = layoutFor(n);
  const center = centerFor(n);
  const hero = mySeatIndex ?? 0;
  const bb = state.config.bigBlind;
  const live = state.street !== 'waiting' && state.street !== 'showdown';
  const settled = !live;
  const winners = settled && state.lastHandLog?.handId === state.handId ? state.lastHandLog.winners : [];
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const slotOf = (seatIndex: number) => slots[slotFor(seatIndex, hero, n)];

  const showdown = useMemo(() => computeShowdown(state, mySeatIndex), [state, mySeatIndex]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const { events, lastStamp } = useSeatActionEvents(state, { heroPlayerId: mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null });
  const { smallBlind, bigBlind } = state.config;
  const chipSet = useMemo(() => tableChips(smallBlind, bigBlind), [smallBlind, bigBlind]);
  const stageW = useStageWidth(stageRef);
  const compactRow = stageW < COMPACT_STAGE_PX;
  /** The own stack as a row of grab handles (pitch and shift: `.is-hero` in table.css, in chip units). */
  const heroRow = (available: number, stack: number, seatIndex: number) => {
    const s = stageW / 1440;
    return buildHeroRow(available, stack, chipSet, seatIndex, compactRow ? { columns: 3, pitch: Math.max(30, 24 / s), shift: -8 / s } : { columns: 4, pitch: Math.max(30, 24 / s), shift: 0 });
  };
  const { flights, winLabels, betHold, stackHold, betChips, potPile, potPulse, removeFlight } = useChipFlights(state, events, slotOf, center, {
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
  const heroWinLabel = mySeatIndex !== null ? winLabels.find((l) => l.playerId === state.seats[mySeatIndex]?.playerId) : undefined;

  const dealerSlot = state.dealerSeatIndex >= 0 ? slotOf(state.dealerSeatIndex) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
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
  const heroCards = (heroSeat?.holeCards?.filter(Boolean) ?? []) as CardCode[];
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
  useEffect(() => {
    setMuckedHeroHand((cur) =>
      nextMuckedHand(cur, { handId: state.handId, status: heroStatus, cards: heroFolded ? [] : heroCards, known: knownHero ? { handId: state.handId, cards: knownHero } : null }),
    );
    if (heroFolded && muckKey) markHeroMuckLanded(muckKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.handId, heroStatus, heroCardsKey, muckKeyStr]);
  const showMuck = shouldShowMuck(muckedHeroHand, state.handId, heroStatus);

  const pause = pauseNotice(state);
  // Settlement halt: between the board's bottom edge (53.6 %) and the pot plaque, so no card is covered.
  const ALERT_ANCHOR = { x: OVERLAY_ANCHOR.x, y: 56.6 };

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
  useEffect(() => {
    if (!stickerOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (stickerZoneRef.current?.contains(t) || t.closest('.kyoto-seat.is-hero') || t.closest('.kyoto-sticker-menu')) return;
      onStickerOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStickerOpenChange(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [stickerOpen, onStickerOpenChange]);

  const sideCount = state.sidePots.length > 1 ? state.sidePots.length - 1 : 0;
  const sideTitle = sideCount
    ? state.sidePots.map((p, i) => `${i === 0 ? 'Main' : 'Side'} ${fmt(p.amount)}`).join(' · ')
    : '';

  const boardCentre = { x: COMMUNITY.centerX, y: COMMUNITY.centerY };

  return (
    <HandHighlightProvider>
    <TableChipSkin.Provider value={heroSeat?.chips}>
    <div className="kyoto-viewport kyoto-viewport--live">
      <div className="kyoto-stage" ref={stageRef}>
        <div className="kyoto-table-wrap" style={{ left: pct(TABLE_FRAME.centerX), top: pct(TABLE_FRAME.centerY), width: pct(TABLE_FRAME.widthPct) }}>
          {tableImg ? (
            <img className="kyoto-table-img" src={tableImg} alt="" draggable={false} />
          ) : (
            <div className="kyoto-table-img kyoto-table-css" style={{ aspectRatio: TABLE_FRAME.aspect }} aria-hidden />
          )}
          {emblem && <img className="kyoto-felt-watermark" src={emblem} alt="" draggable={false} />}
          {heroWinLabel && <span key={`rim-${heroWinLabel.id}`} className="kyoto-table-jade" aria-hidden />}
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

        <PotCluster
          center={center}
          potTotal={state.potTotal}
          pile={potPile}
          pulseKey={potPulse}
          sideCount={sideCount}
          sideTitle={sideTitle}
          text={fmt(state.potTotal)}
        />

        {pause && (
          <div className={`kyoto-pause${pause.alert ? ' is-alert' : ''}`} style={at(pause.alert ? ALERT_ANCHOR : OVERLAY_ANCHOR)}
            {...(pause.alert ? { role: 'alert' } : {})}>
            {pause.text}
          </div>
        )}

      {/* Seats */}
      {Array.from({ length: n }, (_, seatIndex) => {
        const slot = slotOf(seatIndex);
        if (!slot) return null;
        const seat = state.seats[seatIndex] ?? null;
        if (!seat) {
          const canSit = mySeatIndex === null;
          const canInvite = !canSit && !!onInvite;
          return (
            <div className="pt-at kyoto-z-stool" key={`empty-${seatIndex}`} style={at(slot.stool)}>
              <button
                type="button"
                className={`kyoto-empty ${canSit ? 'can-sit' : 'is-quiet'}`}
                data-qa={canSit ? 'empty-seat' : canInvite ? 'empty-seat-invite' : undefined}
                disabled={!canSit && !canInvite}
                onClick={() => (canSit ? onEmptySeat(seatIndex) : onInvite?.())}
                aria-label={canSit ? `Platz ${seatIndex + 1} einnehmen` : 'Freund einladen'}
              >
                <span className="kyoto-empty-ring" aria-hidden />
                {canSit ? <span>Platz</span> : canInvite ? <span className="kyoto-empty-invite">Einladen</span> : null}
              </button>
            </div>
          );
        }
        const isMe = seat.seatIndex === mySeatIndex;
        const win = winners.find((w) => w.playerId === seat.playerId);
        const mask = visibleCardMask(seat, isMe);
        const tabled = tabledCardMask(seat, state.street);
        const land = slot.showCards ?? slot.betChips;
        const geo = isMe ? HOLE_GEOMETRY.hero : HOLE_GEOMETRY.opp;
        const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
        const folded = seat.status === 'folded';
        const isActive = state.activeSeatIndex === seat.seatIndex;
        const dealFrom = offsetCqw(slot.cards, boardCentre);
        const label = winLabels.find((l) => l.playerId === seat.playerId);
        const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
        const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
        /** A won pot joins the stack when it lands, not when the server books it. */
        const shownStack = stackHold[seat.seatIndex] ?? seat.stack;
        return (
          <div key={seat.playerId || `seat-${seatIndex}`}>
            {/* Andon floor light under the stool (above basalt + table rim, below everything else) */}
            <div className="pt-at kyoto-z-floor-light" style={at(slot.stool)}>
              <SeatFloorLight
                active={isActive}
                hero={isMe}
                timerSec={state.config.turnTimerSec}
                deadlineTs={isActive ? state.turnDeadlineTs : null}
                allin={seat.status === 'allin' && !handOver}
                fx={fx}
              />
            </div>

            {/* Player stack on the felt edge (hero: interactive betting columns + staged pile) */}
            {isMe && (
              <HeroChipBetting
                seat={seat}
                slot={slot}
                stack={shownStack}
                rowOf={(available) => heroRow(available, shownStack, seat.seatIndex)}
                compact={compactRow}
                betChips={betChips(seat.seatIndex, shownBet)}
                stageRef={stageRef}
                stagingBar={heroStagingBar}
              />
            )}
            {!isMe && shownStack > 0 && (
              <div className="pt-at kyoto-z-stack" style={at(slot.stackChips)}>
                <ChipStack variant="playerStack" columns={buildStackPile(shownStack, chipSet, seat.seatIndex)} />
              </div>
            )}

            {/* Hole cards (hero in front of the stool, opponents behind it) */}
            <div className={`pt-at ${isMe ? 'kyoto-z-hero-cards' : mask.some(Boolean) ? 'kyoto-z-shown' : 'kyoto-z-cards'}`} style={at(slot.cards)}>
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
                isWinner={!!win}
                deadlineTs={isActive ? state.turnDeadlineTs : null}
                timerSec={state.config.turnTimerSec}
                bigBlind={bb}
                showBB={showBB}
                onOwnClick={onOwnSeat}
                stickerOpen={isMe && stickerOpen}
                fx={fx}
                stampId={lastStamp[seat.playerId]}
                handOver={handOver}
                onTakeOver={
                  mySeatIndex === null && seat.isBot && !seat.reservedForPlayerId && state.config.mode !== 'competitive'
                    ? () => onEmptySeat(seat.seatIndex)
                    : undefined
                }
              />
            </div>

            {/* Frameless WIN / action callout right above the stool (one per seat, above every table layer) */}
            <div className="pt-at kyoto-z-callout" style={at(slot.stool)}>
              <SeatActionCallout
                seatIndex={seat.seatIndex}
                handId={state.handId}
                events={fx}
                side={calloutSide(slot.stool, isMe)}
              />
            </div>

            {/* Tomato target ring over every other occupied stool while the hero aims */}
            {tomatoTargeting && !isMe && (
              <div className="pt-at kyoto-z-tomato-target" style={at(slot.stool)}>
                <button
                  type="button"
                  className="kyoto-tomato-target"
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

            {/* Street bet: clay chips + hairline amount (chips arrive via ChipFlightLayer) */}
            {shownBet > 0 && (
              <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={at(slot.betChips)}>
                <ChipStack variant="streetBet" columns={pileColumns(betChips(seat.seatIndex, shownBet), betPileMax(slot), betSeed(seat.seatIndex))} />
                <BetTag text={fmt(shownBet)} side={!!slot.betCompact} />
              </div>
            )}

            {/* Win label: a calm "+N" rising above the winner's stack */}
            {label && !isMe && (
              <div className="pt-at kyoto-z-win" style={at(slot.stackChips)}>
                <motion.span
                  className="kyoto-win tabular-nums"
                  data-qa="win-amount"
                  initial={{ opacity: 0, y: '-1.2cqw' }}
                  animate={{
                    opacity: [0, 1, 1, 0],
                    y: reduce ? ['-2.6cqw', '-2.6cqw', '-2.6cqw', '-2.6cqw'] : ['-1.2cqw', '-2.6cqw', '-2.9cqw', '-3.2cqw'],
                  }}
                  transition={{ duration: WIN_LABEL_MS / 1000, times: [0, 0.3, 0.82, 1], ease: EASE_GLIDE }}
                >
                  +<AmountText text={fmt(label.net)} />
                </motion.span>
              </div>
            )}
          </div>
        );
      })}

      {/* Dealer puck slides between seats */}
      {dealerSlot && state.seats[state.dealerSeatIndex] && (
        <motion.img
          className="kyoto-dealer-puck kyoto-z-puck"
          data-qa="dealer-puck"
          src="/assets/chips/dealer-puck.webp"
          alt="Dealer"
          draggable={false}
          initial={false}
          animate={{ left: pct(dealerSlot.dealerButton.x), top: pct(dealerSlot.dealerButton.y) }}
          transition={{ type: 'spring', stiffness: 150, damping: 20 }}
        />
      )}

      <ChipFlightLayer flights={flights} onDone={removeFlight} />

      {/* Hero won: big net "+N" on the table axis (jade washi, mono, 1.8s) */}
      {heroWinLabel && (
        <div className="pt-at kyoto-z-win-plus" key={`plus-${heroWinLabel.id}`} style={at(WIN_PLUS)}>
          <WinPlus text={fmt(heroWinLabel.net)} />
        </div>
      )}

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
              <Sticker src={def.src} fallback={def.src} label={def.label} />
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
          <div className="kyoto-slot-hand" style={{ ['--hand-room' as string]: handRoomCqw }}>{heroCaption}</div>
        </div>
      )}
      {heroOverlay && heroSeat && (
        <div className="pt-at kyoto-z-reveal" style={at(TOMATO_BUTTON)}>
          <div className="kyoto-reveal-slot">{heroOverlay}</div>
        </div>
      )}
      {overlay && (
        <div className="kyoto-slot-overlay" style={at(OVERLAY_ANCHOR)}>
          {overlay}
        </div>
      )}
      </div>
    </div>
    </TableChipSkin.Provider>
    </HandHighlightProvider>
  );
}
