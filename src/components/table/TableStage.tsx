import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';
import emojis from '../../config/emojis.json';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { EmojiEvent } from '../../hooks/useRoomConnection';
import CardView from '../common/CardView';
import ChipStack from '../common/ChipStack';
import Sticker from '../common/Sticker';
import { fmtAmount } from '../common/format';
import { visibleCardMask } from '../common/game';
import Seat from './Seat';
import { blindMarkerPos, layoutFor, slotFor } from './layout';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  emojiMuted: boolean;
  showBB: boolean;
  onToggleBB: () => void;
  onEmptySeat: (seatIndex: number) => void;
  onOwnSeat: () => void;
  overlay?: ReactNode;
}

const pct = (n: number) => `${n}%`;

export default function TableStage({
  state, mySeatIndex, emojiEvents, emojiMuted, showBB, onToggleBB, onEmptySeat, onOwnSeat, overlay,
}: Props) {
  const tableImg = useRasterAsset('table');
  const n = Math.min(9, Math.max(2, state.config.maxSeats));
  const slots = layoutFor(n);
  const hero = mySeatIndex ?? 0;
  const bb = state.config.bigBlind;
  const settled = state.street === 'waiting' || state.street === 'showdown';
  const winners = settled ? state.lastHandLog?.winners ?? [] : [];
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const slotOf = (seatIndex: number) => slots[slotFor(seatIndex, hero, n)];

  const dealerSlot = state.dealerSeatIndex >= 0 ? slotOf(state.dealerSeatIndex) : undefined;

  return (
    <div className="poker-stage">
      {tableImg ? (
        <img className="poker-table-img" src={tableImg} alt="" draggable={false} />
      ) : (
        <div className="table-css" aria-hidden>
          <div className="table-css-felt" />
        </div>
      )}

      {/* Pot + board */}
      <div className="table-center">
        {state.potTotal > 0 && (
          <motion.div className="pot-display" key="pot" layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
            <span className="pot-label">Pot</span>
            <span className="pot-amount tabular-nums">{fmt(state.potTotal)}</span>
            {state.sidePots.length > 1 && (
              <span className="side-pots tabular-nums">
                {state.sidePots.map((p, i) => (i === 0 ? `Main ${fmt(p.amount)}` : `Side ${fmt(p.amount)}`)).join(' · ')}
              </span>
            )}
          </motion.div>
        )}
        <div className="board">
          <AnimatePresence>
            {state.board.map((c, i) => (
              <CardView key={`${state.handId}-${c}`} code={c} delay={i < 3 ? i * 0.13 : 0} className="board-card" />
            ))}
          </AnimatePresence>
        </div>
        {overlay && <div className="table-overlay">{overlay}</div>}
      </div>

      {state.isPaused && <div className="pause-banner">Pizzapause — das Spiel ist pausiert</div>}

      {/* Seats */}
      {Array.from({ length: n }, (_, seatIndex) => {
        const slot = slotOf(seatIndex);
        if (!slot) return null;
        const seat = state.seats[seatIndex] ?? null;
        if (!seat) {
          const canSit = mySeatIndex === null;
          return (
            <div className="anchor" key={`empty-${seatIndex}`} style={{ left: pct(slot.stool.x), top: pct(slot.stool.y) }}>
              <button
                type="button"
                className={`empty-seat ${canSit ? 'can-sit' : ''}`}
                disabled={!canSit}
                onClick={() => onEmptySeat(seatIndex)}
                aria-label={`Platz ${seatIndex + 1} einnehmen`}
              >
                <img src="/assets/ui/empty-seat-marker.svg" alt="" draggable={false} />
                {canSit && <span>Platz nehmen</span>}
              </button>
            </div>
          );
        }
        const isMe = seat.seatIndex === mySeatIndex;
        const win = winners.find((w) => w.playerId === seat.playerId);
        const isHeroSlot = isMe;
        const mask = visibleCardMask(seat, isMe);
        const showCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
        const folded = seat.status === 'folded';
        const blindPos = blindMarkerPos(slot);
        return (
          <div key={seat.playerId || `seat-${seatIndex}`}>
            <div className="anchor" style={{ left: pct(slot.stool.x), top: pct(slot.stool.y) }}>
              <Seat
                seat={seat}
                isMe={isMe}
                isActive={state.activeSeatIndex === seat.seatIndex}
                isWinner={!!win}
                winAmount={win?.amount ?? 0}
                deadlineTs={state.activeSeatIndex === seat.seatIndex ? state.turnDeadlineTs : null}
                timerSec={state.config.turnTimerSec}
                bigBlind={bb}
                showBB={showBB}
                onToggleBB={onToggleBB}
                onOwnClick={onOwnSeat}
              />
            </div>

            {/* Hole cards */}
            <div className="anchor" style={{ left: pct(slot.cards.x), top: pct(slot.cards.y) }}>
              <AnimatePresence>
                {showCards && !folded && (
                  <motion.div
                    key={`${state.handId}-${seat.playerId}`}
                    className={`hole-cards ${isHeroSlot ? 'is-hero' : ''} ${win ? 'is-winner' : ''}`}
                    exit={{ opacity: 0, y: -12, transition: { duration: 0.25 } }}
                  >
                    {[0, 1].map((i) => {
                      const code = seat.holeCards?.[i] ?? null;
                      const faceUp = !!code && mask[i];
                      return (
                        <CardView
                          key={`${seat.playerId}-${i}-${faceUp ? code : 'back'}`}
                          code={faceUp ? code : null}
                          rotate={i === 0 ? -6 : 6}
                          delay={(seat.seatIndex % n) * 0.06 + i * 0.1}
                          highlight={!!win && faceUp}
                        />
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Bet chips */}
            <div className="anchor" style={{ left: pct(slot.betChips.x), top: pct(slot.betChips.y) }}>
              <AnimatePresence>
                {seat.currentBet > 0 && (
                  <ChipStack
                    key={`bet-${state.handId}-${state.street}-${seat.playerId}`}
                    amount={seat.currentBet}
                    label={fmt(seat.currentBet)}
                    fromX={(slot.stool.x - slot.betChips.x) * 4}
                    fromY={(slot.stool.y - slot.betChips.y) * 4}
                  />
                )}
              </AnimatePresence>
            </div>

            {/* SB / BB marker */}
            {(state.sbSeatIndex === seat.seatIndex || state.bbSeatIndex === seat.seatIndex) && state.street !== 'waiting' && (
              <div className="anchor" style={{ left: pct(blindPos.x), top: pct(blindPos.y) }}>
                <motion.img
                  className="role-button"
                  src={state.bbSeatIndex === seat.seatIndex ? '/assets/chips/bb-button.svg' : '/assets/chips/sb-button.svg'}
                  alt={state.bbSeatIndex === seat.seatIndex ? 'Big Blind' : 'Small Blind'}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  draggable={false}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Dealer button (slides between seats) */}
      {dealerSlot && state.seats[state.dealerSeatIndex] && (
        <motion.img
          className="role-button dealer"
          src="/assets/chips/dealer-button.svg"
          alt="Dealer"
          draggable={false}
          initial={false}
          animate={{ left: pct(dealerSlot.dealerButton.x), top: pct(dealerSlot.dealerButton.y) }}
          transition={{ type: 'spring', stiffness: 150, damping: 20 }}
        />
      )}

      {/* Emoji stickers */}
      {!emojiMuted &&
        emojiEvents.map((ev) => {
          const slot = slotOf(ev.seatIndex);
          const def = emojis.find((e) => e.id === ev.emojiId);
          if (!slot || !def) return null;
          return (
            <div key={ev.key} className="emoji-bubble" style={{ left: pct(slot.emojiBubble.x), top: pct(slot.emojiBubble.y) }}>
              <Sticker src={def.src} fallback={def.fallback} label={def.label} />
            </div>
          );
        })}
    </div>
  );
}
