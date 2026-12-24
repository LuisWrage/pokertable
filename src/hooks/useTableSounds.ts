import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { tableStateCues } from '../audio/tableCues';
import { emoteSound } from '../audio/emoteSound';
import type { EmojiEvent } from './useRoomConnection';
import type { PublicTableState } from '../../shared/types/protocol';

/**
 * Deal, flip and show sounds from the difference between two states, in one place for every layout.
 * Seat actions (check to all-in, fold) and the pot win play from useSeatActionEvents, timed to the motion on the table.
 */
export function useTableSounds(state: PublicTableState | null, mySeatIndex: number | null, emojiEvents: EmojiEvent[], emojiOn: boolean) {
  const [soundOn, setSoundOn] = useState(() => !soundEngine.isMuted());
  const prev = useRef<PublicTableState | null>(null);
  const cueTimers = useRef<number[]>([]);
  useEffect(() => () => cueTimers.current.forEach((t) => window.clearTimeout(t)), []);
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    prev.current = state;
    if (!p) return;
    for (const cue of tableStateCues(p, state, mySeatIndex)) {
      if (cue.at <= 0) soundEngine.play(cue.name, { gain: cue.gain });
      else cueTimers.current.push(window.setTimeout(() => soundEngine.play(cue.name, { gain: cue.gain }), cue.at));
    }
  }, [state, mySeatIndex]);

  const lastEmojiKey = useRef('');
  useEffect(() => {
    const last = emojiEvents[emojiEvents.length - 1];
    if (last && last.key !== lastEmojiKey.current) {
      lastEmojiKey.current = last.key;
      if (emojiOn) soundEngine.play(emoteSound(last.emojiId));
    }
  }, [emojiEvents, emojiOn]);

  const toggleSound = () => {
    const next = !soundOn;
    soundEngine.setMuted(!next);
    if (next) soundEngine.unlock();
    setSoundOn(next);
  };
  return { soundOn, toggleSound };
}
