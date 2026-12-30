import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { feel } from '../utils/feel';
import { CLOCK_SILENT, clockSays, type ClockSaid } from '../audio/tableCues';

/**
 * Hero only: what the own turn clock lets hear and feel (`clockSays`). `heroTurn` ends with the decision, not only with
 * the answer of the table. A new deadline ticks its seconds anew; call and warning stay said until a clock has more time.
 */
export function useHeroTimerTicks(deadlineTs: number | null, turnSec: number, heroTurn: boolean): void {
  const said = useRef<ClockSaid>(CLOCK_SILENT);
  const deadline = useRef<number | null>(null);
  useEffect(() => {
    if (!heroTurn || deadlineTs === null) return;
    if (deadline.current !== deadlineTs) {
      deadline.current = deadlineTs;
      said.current = { ...said.current, second: null };
    }
    const check = () => {
      const now = clockSays(said.current, deadlineTs, turnSec, Date.now());
      said.current = now.said;
      if (now.sound) soundEngine.play(now.sound);
      if (now.feel) feel(now.feel);
    };
    check();
    const id = window.setInterval(check, 100);
    return () => window.clearInterval(id);
  }, [deadlineTs, turnSec, heroTurn]);
}
