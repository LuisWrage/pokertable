import { useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ChallengeSteps } from '../../hooks/useRoomConnection';
import type { PublicTableState } from '../../../shared/types/protocol';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import { fmtAmount } from '../../../shared/utils/format';
import { pauseNotice } from '../../utils/pauseNotice';
import { spokenMove } from '../../utils/spokenTurn';
import { winnerLine } from '../../utils/winnerLine';
import { DUR, EASE } from '../ui/motion';
import ChallengeNote from './ChallengeNote';
import PauseSign from './PauseSign';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
  /** The connection is gone: what the table last said may be over, so nothing is said (ConnectionLine). */
  lost: boolean;
  /** Spoken amounts in big blinds, as on the table. */
  showBB?: boolean;
  /** What the hand on the table counted for, shown under its result. */
  challengeSteps?: ChallengeSteps | null;
}

interface Banner {
  key: string;
  /** One line. Where it does not fit, the parts at the end drop out, the first one always stays. */
  parts: string[];
  /** `hero`: the own turn. `won`: the own win. Both are large, all else is quiet. */
  tone: 'quiet' | 'hero' | 'phase' | 'result' | 'won';
}

const isResult = (tone?: Banner['tone']) => tone === 'result' || tone === 'won';

function bannerFor(state: PublicTableState, mySeatIndex: number | null): Banner | null {
  const seated = state.seats.filter((s) => s !== null).length;
  // Hand decided: who wins. With what stands on the plate at the cards (WinningHandName).
  if (state.lastHandLog?.handId === state.handId) {
    const heroId = mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId ?? null : null;
    const line = winnerLine(state.lastHandLog, heroId);
    if (line) return { key: `win-${state.handId}`, parts: line.split(/(?= · | beide Male$)/), tone: line === 'Du gewinnst' ? 'won' : 'result' };
  }
  if (state.dealChoice) {
    const { seatIndex, playerId } = state.dealChoice;
    const dealer = state.seats[seatIndex];
    if (dealer?.playerId !== playerId) return null;
    if (seatIndex === mySeatIndex) return { key: 'hero-deal', parts: ['2 oder 3 Karten?'], tone: 'hero' };
    return { key: `opp-deal-${playerId}`, parts: [dealer.name, ' wählt 2 oder 3 Karten'], tone: 'quiet' };
  }
  if (state.discard) {
    const mine = mySeatIndex !== null ? state.seats[mySeatIndex] : null;
    if (mine?.threeCards) return { key: `hero-discard-${state.handId}`, parts: ['Leg eine Karte weg'], tone: 'hero' };
    return { key: `opp-discard-${state.handId}`, parts: ['Alle legen eine Karte weg'], tone: 'quiet' };
  }
  if (state.twiceOffer) {
    const mine = mySeatIndex !== null ? state.seats[mySeatIndex] : null;
    if (mine && state.twiceOffer.waiting.includes(mine.playerId)) return { key: `hero-twice-${state.handId}`, parts: ['Zweimal austeilen?'], tone: 'hero' };
    return { key: `opp-twice-${state.handId}`, parts: ['Zweimal austeilen?'], tone: 'quiet' };
  }
  if (state.twice && state.street !== 'showdown') {
    const { run, winners } = state.twice;
    if (run === 2) return { key: `twice-2-${state.handId}`, parts: ['Zweites Mal'], tone: 'phase' };
    if (!winners) return { key: `twice-1-${state.handId}`, parts: ['Erstes Mal'], tone: 'phase' };
    const who = winners.map((w) => (w.playerId === (mySeatIndex !== null ? state.seats[mySeatIndex]?.playerId : null) ? 'du' : w.name)).join(' und ');
    return { key: `twice-half-${state.handId}`, parts: [`Halber Pot: ${who}`], tone: 'result' };
  }
  if (state.street === 'showdown') return { key: `sd-${state.handId}`, parts: ['Showdown'], tone: 'phase' };
  // Everybody who sits, and every private or competitive table, reads this on the cloth already.
  if (state.street === 'waiting') return seated < 2 && mySeatIndex === null && isPublicTable(state) ? { key: 'wait', parts: ['Warte auf Spieler'], tone: 'phase' } : null;
  const active = state.activeSeatIndex;
  if (active === null) return null;
  const seat = state.seats[active];
  if (!seat) return null;
  if (active === mySeatIndex) return { key: `hero-${state.handId}-${state.actionSeq}`, parts: ['Du bist am Zug'], tone: 'hero' };
  return { key: `opp-${seat.playerId}`, parts: [seat.name, ' ist am Zug'], tone: 'quiet' };
}

/** Top centre, plain type on the floor: whose turn it is, the phase, who wins. The own turn and the own win are large, all else is quiet.
    A break has a sign of its own there, for as long as it lasts. */
export default function TurnBanner({ state, mySeatIndex, lost, showBB = false, challengeSteps = null }: Props) {
  const calm = useReducedMotion();
  const pause = pauseNotice(state);
  const b = lost || pause ? null : bannerFor(state, mySeatIndex);
  // How long the large line is to read: the narrow line of a phone sets its width and its type by it. It stays known while
  // that line fades, so the words leave from where they stood.
  const [chars, setChars] = useState(0);
  const long = b?.tone === 'hero' || b?.tone === 'won' ? b.parts.join('').length : 0;
  if (long && long !== chars) setChars(long);
  // The seat that was on the clock before this picture of the table: its move is said together with whose turn it is now.
  const move = `${state.handId}-${state.street}-${state.actionSeq}`;
  const [turn, setTurn] = useState({ move, handId: state.handId, seat: state.activeSeatIndex, moved: null as number | null });
  if (turn.move !== move) setTurn({ move, handId: state.handId, seat: state.activeSeatIndex, moved: turn.handId === state.handId ? turn.seat : null });
  if (pause) {
    return (
      <div className="kyoto-turn-banner-slot">
        <PauseSign text={pause.text} alert={pause.alert} />
      </div>
    );
  }
  const moved = b && !isResult(b.tone) ? spokenMove(state, mySeatIndex, turn.moved, (chips) => fmtAmount(chips, state.config.bigBlind, showBB)) : '';
  const spoken = [moved, b?.parts.join('')].filter(Boolean).join('. ');
  return (
    <div className="kyoto-turn-banner-slot" style={chars ? ({ '--chars': chars } as CSSProperties) : undefined}>
      {/* Spoken: one line for each move, with the bet of whoever made it and whose turn it is now, for each break and each result. */}
      <span className="kyoto-sr-only" aria-live="polite" data-qa="spoken">
        <span key={`${move}-${b?.key}`}>{spoken}</span>
      </span>
      <AnimatePresence mode="wait" initial={false}>
        {b && (
          <motion.div
            key={b.tone === 'hero' ? 'hero' : b.key}
            aria-hidden
            className={`kyoto-turn-text is-${b.tone}`}
            data-qa={isResult(b.tone) ? 'winner-line' : 'turn-banner'}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: calm ? DUR.calm : DUR.enter, ease: EASE.out } }}
            exit={{ opacity: 0, transition: { duration: DUR.press, ease: EASE.in } }}
          >
            {b.parts.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      {isResult(b?.tone) && challengeSteps?.handId === state.handId && challengeSteps.steps.length > 0 && <ChallengeNote steps={challengeSteps.steps} />}
    </div>
  );
}
