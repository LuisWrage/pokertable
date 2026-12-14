import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { CardCode, PublicTableState } from '../../types/protocol';
import emojis from '../../config/emojis.json';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { EmojiEvent } from '../../hooks/useRoomConnection';
import Sticker from '../common/Sticker';
import { fmtAmount } from '../common/format';
import { visibleCardMask } from '../common/game';
import '../../styles/table.css';
import BetTag, { AmountText } from './BetTag';
import { BoardCards, BoardSlotMarks } from './BoardSlots';
import ChipFlightLayer, { POT_HOLD_MS, useChipFlights } from './ChipFlightLayer';
import ChipStack from './ChipStack';
import HoleCards from './HoleCards';
import { STAGE, centerFor, layoutFor, offsetCqw, slotFor } from './layout';
import PotCluster from './PotCluster';
import Seat from './Seat';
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
  /** Hero hand-strength caption, rendered at layout slot 0 `handLabel` (only while the hero holds cards). */
  heroCaption?: ReactNode;
  /** Show/Muck bar, centred at slot 0 `betChips`. */
  heroOverlay?: ReactNode;
  /** Click on an empty-seat medallion while the hero is already seated. */
  onInvite?: () => void;
}

const pct = (n: number) => `${n}%`;
const at = (p: { x: number; y: number }): CSSProperties => ({ left: pct(p.x), top: pct(p.y) });

export default function TableStage({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onToggleBB, onEmptySeat, onOwnSeat, overlay,
  heroCaption, heroOverlay, onInvite,
}: TableStageProps) {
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

  const showdown = useMemo(() => computeShowdown(state), [state]);
  const lookOf = (code: CardCode) => lookFor(showdown, code);

  const betSum = state.seats.reduce((sum, s) => sum + (s ? s.currentBet : 0), 0);
  const collected = Math.max(0, state.potTotal - betSum);
  const { flights, winLabels, removeFlight } = useChipFlights(state, slotOf, center);

  const dealerSlot = state.dealerSeatIndex >= 0 ? slotOf(state.dealerSeatIndex) : undefined;
  const heroSeat = mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;
  const heroSlot = slots[0];
  const heroHasCards = !!heroSeat && heroSeat.status !== 'folded' && (heroSeat.hasCards || (heroSeat.holeCards?.length ?? 0) > 0);

  const sideCount = state.sidePots.length > 1 ? state.sidePots.length - 1 : 0;
  const sideTitle = sideCount
    ? state.sidePots.map((p, i) => `${i === 0 ? 'Main' : 'Side'} ${fmt(p.amount)}`).join(' · ')
    : '';

  const boardCentre = { x: STAGE.board.x, y: STAGE.board.y };

  return (
    <div className="pt-stage">
      {tableImg ? (
        <img className="pt-table" src={tableImg} alt="" draggable={false} />
      ) : (
        <div className="pt-table pt-table--css" aria-hidden />
      )}
      <div className="pt-lamp" aria-hidden />
      <div className="pt-felt-lamp" aria-hidden />
      {emblem && (
        <img
          className="pt-watermark"
          src={emblem}
          alt=""
          draggable={false}
          style={{ ...at(STAGE.watermark), width: `${STAGE.watermark.dCqw}cqw` }}
        />
      )}

      <BoardSlotMarks />
      <BoardCards board={state.board} handId={state.handId} lookOf={lookOf} />

      <PotCluster
        center={center}
        potTotal={state.potTotal}
        collected={collected}
        streetKey={`${state.handId}-${state.street}`}
        holdMs={POT_HOLD_MS}
        sideCount={sideCount}
        sideTitle={sideTitle}
        text={fmt(state.potTotal)}
      />

      {state.isPaused && (
        <div className="pt-pause" style={at(STAGE.tableOverlay)}>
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
            <div className="pt-at pt-z-stool" key={`empty-${seatIndex}`} style={at(slot.stool)}>
              <button
                type="button"
                className={`pt-empty ${canSit ? 'can-sit' : 'is-quiet'}`}
                disabled={!canSit && !canInvite}
                onClick={() => (canSit ? onEmptySeat(seatIndex) : onInvite?.())}
                aria-label={canSit ? `Platz ${seatIndex + 1} einnehmen` : 'Freund einladen'}
              >
                <img src="/assets/ui/empty-seat-marker.svg" alt="" draggable={false} />
                {canSit ? <span>Platz</span> : canInvite ? <span className="pt-empty-invite">Einladen</span> : null}
              </button>
            </div>
          );
        }
        const isMe = seat.seatIndex === mySeatIndex;
        const win = winners.find((w) => w.playerId === seat.playerId);
        const mask = visibleCardMask(seat, isMe);
        const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
        const folded = seat.status === 'folded';
        const isActive = state.activeSeatIndex === seat.seatIndex;
        const isBB = state.bbSeatIndex === seat.seatIndex;
        const isSB = state.sbSeatIndex === seat.seatIndex;
        const dealFrom = offsetCqw(slot.cards, boardCentre);
        const label = winLabels.find((l) => l.seatIndex === seat.seatIndex);
        return (
          <div key={seat.playerId || `seat-${seatIndex}`}>
            {/* Player stack on the felt edge */}
            {seat.stack > 0 && (
              <div className="pt-at pt-z-stack" style={at(slot.stackChips)}>
                <ChipStack amount={seat.stack} variant="playerStack" className="pt-chips--player" />
              </div>
            )}

            {/* Hole cards (hero in front of the stool, opponents behind it) */}
            <div className={`pt-at ${isMe ? 'pt-z-hero-cards' : 'pt-z-cards'}`} style={at(slot.cards)}>
              <HoleCards
                seat={seat}
                isHero={isMe}
                handId={state.handId}
                mask={mask}
                visible={hasCards && (!folded || isMe)}
                folded={folded}
                dealFrom={dealFrom}
                order={slotFor(seat.seatIndex, hero, n)}
                lookOf={lookOf}
              />
            </div>

            {/* Stool */}
            <div className="pt-at pt-z-stool" style={at(slot.stool)}>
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
              />
            </div>

            {/* Street bet: physical chips inside the brass line + attached brass tag */}
            {seat.currentBet > 0 && (
              <motion.div
                key={`bet-${state.handId}-${state.street}-${seat.playerId}`}
                className="pt-at pt-z-bet"
                initial={{ left: pct(slot.stool.x), top: pct(slot.stool.y), opacity: 0 }}
                animate={{ left: pct(slot.betChips.x), top: pct(slot.betChips.y), opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              >
                <ChipStack amount={seat.currentBet} variant="streetBet" />
                <BetTag text={fmt(seat.currentBet)} side={slot.betTagSide} />
              </motion.div>
            )}

            {/* SB / BB puck on its own anchor */}
            {live && (isBB || isSB) && (
              <div className="pt-at pt-z-puck" style={at(slot.blindPuck)}>
                <motion.img
                  className="pt-puck pt-puck--blind"
                  src={isBB ? '/assets/chips/bb-button.svg' : '/assets/chips/sb-button.svg'}
                  alt={isBB ? 'Big Blind' : 'Small Blind'}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  draggable={false}
                />
              </div>
            )}

            {/* Win label */}
            {label && (
              <div className="pt-at pt-z-win" style={at(slot.betChips)}>
                <motion.span
                  className="pt-win tabular-nums"
                  initial={{ opacity: 0, y: 6, scale: 0.85 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 220, damping: 18 }}
                >
                  +<AmountText text={fmt(label.amount)} />
                </motion.span>
              </div>
            )}
          </div>
        );
      })}

      {/* Dealer puck slides between seats */}
      {dealerSlot && state.seats[state.dealerSeatIndex] && (
        <motion.img
          className="pt-puck pt-puck--dealer pt-z-puck"
          src="/assets/chips/dealer-button.svg"
          alt="Dealer"
          draggable={false}
          initial={false}
          animate={{ left: pct(dealerSlot.dealerButton.x), top: pct(dealerSlot.dealerButton.y) }}
          transition={{ type: 'spring', stiffness: 150, damping: 20 }}
        />
      )}

      <ChipFlightLayer flights={flights} onDone={removeFlight} />

      {/* Emoji stickers */}
      {!emojiMuted &&
        emojiEvents.map((ev) => {
          const slot = slotOf(ev.seatIndex);
          const def = emojis.find((e) => e.id === ev.emojiId);
          if (!slot || !def) return null;
          return (
            <div key={ev.key} className="pt-emoji" style={at(slot.emojiBubble)}>
              <Sticker src={def.src} fallback={def.fallback} label={def.label} />
            </div>
          );
        })}

      {/* Slots owned by the HUD shell */}
      {heroCaption && heroHasCards && heroSlot?.handLabel && (
        <div
          className="pt-slot-caption"
          style={{
            ...at(heroSlot.handLabel),
            ...(heroSlot.handLabelMaxwCqw ? ({ '--pt-hand-label-maxw': `${heroSlot.handLabelMaxwCqw}cqw` } as CSSProperties) : {}),
          }}
        >
          {heroCaption}
        </div>
      )}
      {heroOverlay && heroSlot && (
        <div className="pt-slot-hero-overlay" style={at(heroSlot.betChips)}>
          {heroOverlay}
        </div>
      )}
      {overlay && (
        <div className="pt-slot-overlay" style={at(STAGE.tableOverlay)}>
          {overlay}
        </div>
      )}
    </div>
  );
}
