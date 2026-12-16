import { useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { timerTickSecond } from '../audio/tableCues';

/**
 * Hero only: a quiet tick on every whole second of the last five (5, 4, 3, 2, 1) of the own turn clock.
 * Each second ticks once; a new turn (new deadline) starts fresh.
 */
export function useHeroTimerTicks(deadlineTs: number | null, heroTurn: boolean): void {
  const ticked = useRef<{ deadline: number | null; second: number | null }>({ deadline: null, second: null });
  useEffect(() => {
    if (!heroTurn || deadlineTs === null) return;
    if (ticked.current.deadline !== deadlineTs) ticked.current = { deadline: deadlineTs, second: null };
    const check = () => {
      const sec = timerTickSecond(deadlineTs, Date.now());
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
