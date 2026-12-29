import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { feel } from '../utils/feel';
import { timerTickSecond } from '../audio/tableCues';

const FELT_FROM_S = 3;

/**
 * Hero only: a quiet tick on every whole second of the last five (5, 4, 3, 2, 1) of the own turn clock. With three left
 * the hand is warned, once. `heroTurn` ends with the decision, not only with the answer of the table.
 * Each second ticks once; a new turn (new deadline) starts fresh.
 */
export function useHeroTimerTicks(deadlineTs: number | null, heroTurn: boolean): void {
  const ticked = useRef<{ deadline: number | null; second: number | null }>({ deadline: null, second: null });
  // Armed again only by a clock with more time on it, not by a deadline that was corrected by a few milliseconds.
  const warned = useRef(false);
  useEffect(() => {
    if (!heroTurn || deadlineTs === null) return;
    if (ticked.current.deadline !== deadlineTs) ticked.current = { deadline: deadlineTs, second: null };
    const check = () => {
      const sec = timerTickSecond(deadlineTs, Date.now());
      if (sec === null || sec > FELT_FROM_S) warned.current = false;
      else if (!warned.current) {
        warned.current = true;
        feel('hurry');
      }
      if (sec !== null && sec !== ticked.current.second) {
        ticked.current.second = sec;
        soundEngine.play('timerTick');
      }
    };
    check();
    const id = window.setInterval(check, 100);
    return () => window.clearInterval(id);
  }, [deadlineTs, heroTurn]);
}
