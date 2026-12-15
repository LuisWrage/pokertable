import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode, PublicTableState } from '../../types/protocol';
import emojis from '../../config/emojis.json';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { EmojiEvent } from '../../hooks/useRoomConnection';
import Sticker from '../common/Sticker';
import { fmtAmount } from '../common/format';
import { tabledCardMask, visibleCardMask } from '../common/game';
import '../../styles/table.css';
import '../../styles/kyoto-polish.css';
import BetTag, { AmountText } from './BetTag';
import BoardSlots from './BoardSlots';
import { useSeatActionEvents, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import ChipFlightLayer, { EASE_GLIDE, WIN_LABEL_MS, useChipFlights } from './ChipFlightLayer';
import ChipStack from './ChipStack';
import { HandHighlightProvider } from './handHighlightContext';
import HeroChipBetting from './HeroChipBetting';
import { useBetDraft } from '../../hooks/useBetDraft';
import HoleCards, { HOLE_GEOMETRY, type FoldDrag } from './HoleCards';
import TableShowCards from './TableShowCards';
import MuckPeek from './MuckPeek';
import WinPlus from './WinPlus';
import { COMMUNITY, FOLD_HINT, OVERLAY_ANCHOR, TABLE_FRAME, WIN_PLUS, centerFor, layoutFor, offsetCqw, slotFor } from './layout';
import PotCluster from './PotCluster';
import Seat from './Seat';
import SeatFloorLight from './SeatFloorLight';
import { computeShowdown, lookFor } from './showdown';

export interface TableStageProps {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  onToggleBB: () => void;
  onEmptySeat: (seatIndex: number) => void;
  onOwnSeat: () => void;
  overlay?: ReactNode;
  /** Hero hand readout, directly below the hero's hole cards (only while the hero holds cards and has not folded). */
  heroCaption?: ReactNode;
  /** Show/Muck bar, centred at slot 0 `betChips`. */
  heroOverlay?: ReactNode;
  /** Click on an empty-seat medallion while the hero is already seated. */
  onInvite?: () => void;
  /** "− Betrag +" staging bar, placed directly above the hero's staged chip pile. */
  heroStagingBar?: ReactNode;
}

const pct = (n: number) => `${n}%`;
const NO_FX: SeatActionEvent[] = [];
const at = (p: { x: number; y: number }): CSSProperties => ({ left: pct(p.x), top: pct(p.y) });

export default function TableStage({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onToggleBB, onEmptySeat, onOwnSeat, overlay,
  heroCaption, heroOverlay, onInvite, heroStagingBar,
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
  const winners = settled ? state.lastHandLog?.winners ?? [] : [];
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const slotOf = (seatIndex: number) => slots[slotFor(seatIndex, hero, n)];

  const showdown = useMemo(() => computeShowdown(state, mySeatIndex), [state, mySeatIndex]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const { events, lastStamp } = useSeatActionEvents(state);
  const { flights, winLabels, betHold, potShown, potPulse, removeFlight } = useChipFlights(state, events, slotOf, center, betDraft?.ownGlideRef);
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
  const heroWinLabel = mySeatIndex !== null ? winLabels.find((l) => l.seatIndex === mySeatIndex) : undefined;

  const dealerSlot = state.dealerSeatIndex >= 0 ? slotOf(state.dealerSeatIndex) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
  const heroSlot = slots[0];
  const heroHasCards = !!heroSeat && heroSeat.status !== 'folded' && (heroSeat.hasCards || (heroSeat.holeCards?.length ?? 0) > 0);

  // ---- hero's own folded hand: client-only muck pile (never sent to anyone), cleared with the next hand ----
  const [muckedHeroHand, setMuckedHeroHand] = useState<{ handId: string; cards: CardCode[] } | null>(null);
  const heroCardsRef = useRef<{ handId: string; cards: CardCode[] } | null>(null);
  const heroCards = heroSeat?.holeCards?.filter(Boolean) ?? [];
  if (heroSeat && heroSeat.status !== 'folded' && heroCards.length >= 2) heroCardsRef.current = { handId: state.handId, cards: heroCards };
  const heroFolded = !!heroSeat && heroSeat.status === 'folded';
  useEffect(() => {
    const known = heroCardsRef.current;
    if (heroFolded && known && known.handId === state.handId) {
      setMuckedHeroHand((cur) => (cur?.handId === state.handId ? cur : { handId: state.handId, cards: known.cards }));
    }
  }, [heroFolded, state.handId]);
  useEffect(() => {
    setMuckedHeroHand((cur) => (cur && cur.handId !== state.handId ? null : cur));
  }, [state.handId]);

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

  const sideCount = state.sidePots.length > 1 ? state.sidePots.length - 1 : 0;
  const sideTitle = sideCount
    ? state.sidePots.map((p, i) => `${i === 0 ? 'Main' : 'Side'} ${fmt(p.amount)}`).join(' · ')
    : '';

  const boardCentre = { x: COMMUNITY.centerX, y: COMMUNITY.centerY };

  return (
    <HandHighlightProvider>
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

        <BoardSlots board={state.board} handId={state.handId} lookOf={lookOf} />

        <PotCluster
          center={center}
          potTotal={state.potTotal}
          shown={potShown}
          pulseKey={potPulse}
          sideCount={sideCount}
          sideTitle={sideTitle}
          text={fmt(state.potTotal)}
        />

        {state.isPaused && (
          <div className="kyoto-pause" style={at(OVERLAY_ANCHOR)}>
            Pizzapause — das Spiel ist pausiert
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
        const label = winLabels.find((l) => l.seatIndex === seat.seatIndex);
        const fx = fxBySeat.get(seat.playerId) ?? NO_FX;
        const shownBet = betHold[seat.seatIndex] ?? seat.currentBet;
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
              <HeroChipBetting seat={seat} slot={slot} bigBlind={bb} stageRef={stageRef} stagingBar={heroStagingBar} />
            )}
            {!isMe && seat.stack > 0 && (
              <div className="pt-at kyoto-z-stack" style={at(slot.stackChips)}>
                <ChipStack amount={seat.stack} variant="playerStack" seatIndex={seat.seatIndex} />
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
                lookOf={lookOf}
                foldDrag={isMe ? foldDrag : undefined}
              />
            </div>

            {/* Table show: tabled cards thrown onto the felt in front of the player (above chips and stools) */}
            <div className="pt-at kyoto-z-throw" style={at(land)}>
              <TableShowCards
                handId={state.handId}
                playerId={seat.playerId}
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

            {/* Stool */}
            <div className="pt-at kyoto-z-stool" style={at(slot.stool)}>
              <Seat
                seat={seat}
                isMe={isMe}
                isActive={isActive}
                isWinner={!!win}
                deadlineTs={isActive ? state.turnDeadlineTs : null}
                timerSec={state.config.turnTimerSec}
                bigBlind={bb}
                showBB={showBB}
                onToggleBB={onToggleBB}
                onOwnClick={onOwnSeat}
                fx={fx}
                stampId={lastStamp[seat.playerId]}
                handOver={handOver}
              />
            </div>

            {/* Street bet: clay chips + hairline amount (chips arrive via ChipFlightLayer) */}
            {shownBet > 0 && (
              <div key={`bet-${state.handId}-${state.street}-${seat.playerId}`} className="pt-at kyoto-z-bet" style={at(slot.betChips)}>
                <ChipStack amount={shownBet} variant="streetBet" seatIndex={seat.seatIndex} />
                <BetTag text={fmt(shownBet)} />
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
      {muckedHeroHand && muckedHeroHand.handId === state.handId && heroFolded && (
        <MuckPeek key={`muck-${muckedHeroHand.handId}`} cards={muckedHeroHand.cards} />
      )}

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
          const def = emojis.find((e) => e.id === ev.emojiId);
          if (!slot || !def) return null;
          return (
            <div key={ev.key} className="kyoto-emoji" style={at(slot.emojiBubble)}>
              <Sticker src={def.src} fallback={def.src} label={def.label} />
            </div>
          );
        })}

      {/* Slots owned by the HUD shell */}
      {heroCaption && heroHasCards && heroSlot && (
        <div className="pt-at kyoto-z-hand" key={`hand-${state.handId}`} style={at(heroSlot.cards)}>
          <div className="kyoto-slot-hand">{heroCaption}</div>
        </div>
      )}
      {heroOverlay && heroSlot && (
        <div className="kyoto-slot-hero-overlay" style={at(heroSlot.betChips)}>
          {heroOverlay}
        </div>
      )}
      {overlay && (
        <div className="kyoto-slot-overlay" style={at(OVERLAY_ANCHOR)}>
          {overlay}
        </div>
      )}
      </div>
    </div>
    </HandHighlightProvider>
  );
}
