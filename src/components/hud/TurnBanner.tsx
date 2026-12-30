import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ChallengeSteps } from '../../hooks/useRoomConnection';
import type { PublicTableState } from '../../../shared/types/protocol';
import { germanHandLabel } from '../../../shared/utils/handNames';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import { winnerLine } from '../../utils/winnerLine';
import ChallengeNote from './ChallengeNote';
import { DUR } from '../../config/motion';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
  /** The connection is gone: what the table last said may be over. */
  lost: boolean;
  /** What the hand on the table counted for, shown under its result. */
  challengeSteps?: ChallengeSteps | null;
}

interface Banner {
  key: string;
  /** One line. Where it does not fit, the parts at the end drop out, the first one always stays. */
  parts: string[];
  tone: 'quiet' | 'hero' | 'phase' | 'result';
  /** The own turn said in fewer words, for a phone line without room for the whole sentence. Only seen, never read out. */
  short?: string;
}

const LOST: Banner = { key: 'lost', parts: ['Verbinde neu …'], tone: 'quiet' };
const BREAK: Banner = { key: 'pause', parts: ['Pizzapause'], tone: 'quiet' };

function bannerFor(state: PublicTableState, mySeatIndex: number | null): Banner | null {
  /** The break of the host. A halt of the settlement has its own line on the felt (settlementNotice.ts). */
  const hostBreak = state.isPaused && !state.settlementError;
  // Between two hands it stands before the result of the last one.
  if (hostBreak && state.street === 'waiting') return BREAK;
  const seated = state.seats.filter((s) => s !== null).length;
  // Hand decided: who wins and with what, in the free status area (the table itself stays clear).
  if (state.lastHandLog?.handId === state.handId) {
    const heroId = mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null;
    const line = winnerLine(state.lastHandLog, heroId);
    if (line) return { key: `win-${state.handId}`, parts: line.split(/(?= · )/), tone: 'result' };
  }
  if (state.dealChoice && !state.isPaused) {
    const { seatIndex, playerId } = state.dealChoice;
    const dealer = state.seats[seatIndex];
    if (dealer?.playerId !== playerId) return null;
    if (seatIndex === mySeatIndex) return { key: 'hero-deal', parts: ['Gibst du 2 oder 3 Karten?'], tone: 'quiet' };
    return { key: `opp-deal-${playerId}`, parts: [dealer.name, ' wählt 2 oder 3 Karten'], tone: 'quiet' };
  }
  if (state.discard && !state.isPaused) {
    const mine = mySeatIndex !== null ? state.seats[mySeatIndex] : null;
    if (mine?.threeCards) return { key: `hero-discard-${state.handId}`, parts: ['Leg eine Karte weg'], short: 'Karte weg', tone: 'hero' };
    return { key: `opp-discard-${state.handId}`, parts: ['Alle legen eine Karte weg'], tone: 'quiet' };
  }
  if (state.twiceOffer && !state.isPaused) {
    const mine = mySeatIndex !== null ? state.seats[mySeatIndex] : null;
    if (mine && state.twiceOffer.waiting.includes(mine.playerId)) return { key: `hero-twice-${state.handId}`, parts: ['Zweimal austeilen?'], short: 'Zweimal?', tone: 'hero' };
    return { key: `opp-twice-${state.handId}`, parts: ['Zweimal austeilen?'], tone: 'quiet' };
  }
  if (state.twice && state.street !== 'showdown') {
    const { run, winners } = state.twice;
    if (run === 2) return { key: `twice-2-${state.handId}`, parts: ['Zweites Mal'], tone: 'phase' };
    if (!winners) return { key: `twice-1-${state.handId}`, parts: ['Erstes Mal'], tone: 'phase' };
    const who = winners.map((w) => (w.playerId === (mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId : null) ? 'du' : w.name)).join(' und ');
    return { key: `twice-half-${state.handId}`, parts: [`Halber Pot: ${who}`, ` · ${germanHandLabel(winners[0].hand)}`], tone: 'result' };
  }
  if (state.street === 'showdown') return { key: `sd-${state.handId}`, parts: ['Showdown'], tone: 'phase' };
  // Everybody who sits, and every private or competitive table, reads this on the cloth already.
  if (state.street === 'waiting') return seated < 2 && mySeatIndex === null && isPublicTable(state) ? { key: 'wait', parts: ['Warte auf Spieler'], tone: 'phase' } : null;
  if (hostBreak) return BREAK;
  const active = state.activeSeatIndex;
  if (active === null || state.isPaused) return null;
  const seat = state.seats[active];
  if (!seat) return null;
  if (active === mySeatIndex) return { key: `hero-${state.handId}-${state.actionSeq}`, parts: ['Du bist am Zug'], short: 'Dein Zug', tone: 'hero' };
  return { key: `opp-${seat.playerId}`, parts: [seat.name, ' ist am Zug'], tone: 'quiet' };
}

/**
 * "Who is on the clock", top centre: frameless type only (no plate, frame, background or dot) for every state.
 * Calm hierarchy: the hero's own turn is white bold with a soft pulse, another player's turn is static warm ink,
 * phase texts (Showdown, Warte auf Spieler) are quieter still. A text change fades in over 180ms.
 */
export default function TurnBanner({ state, mySeatIndex, lost, challengeSteps = null }: Props) {
  const reduce = useReducedMotion();
  const b = lost ? LOST : bannerFor(state, mySeatIndex);
  const hero = b?.tone === 'hero';
  return (
    <div className="kyoto-turn-banner-slot">
      {/* Spoken: the own turn, breaks and results. Every other player's turn would bury them. */}
      <span className="kyoto-sr-only" aria-live="polite">{b && !b.key.startsWith('opp-') ? b.parts.join('') : ''}</span>
      <AnimatePresence mode="wait" initial={false}>
        {b && (
          <motion.div
            // The hero key stays constant during the hero's turn so the pulse never restarts mid-turn.
            key={hero ? 'hero' : b.key}
            aria-hidden
            className={`kyoto-turn-text is-${b.tone}${hero && b.parts[0].length > 14 ? ' is-wordy' : ''}`}
            data-qa={b.tone === 'result' ? 'winner-line' : 'turn-banner'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: DUR.fast, ease: 'easeOut' } }}
            transition={{ duration: reduce ? DUR.still : DUR.base, ease: 'easeOut' }}
          >
            {b.parts.map((part) => (
              <span key={part} className={hero ? 'kyoto-hero-turn-pulse' : undefined} data-short={b.short}>{part}</span>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {b?.tone === 'result' && challengeSteps?.handId === state.handId && challengeSteps.steps.length > 0 && <ChallengeNote key="challenge" steps={challengeSteps.steps} />}
      </AnimatePresence>
    </div>
  );
}
