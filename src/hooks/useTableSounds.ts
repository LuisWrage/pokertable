import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { feel } from '../utils/feel';
import { tableStateCues, tableStateFeel } from '../audio/tableCues';
import { emoteSound } from '../audio/emoteSound';
import type { EmojiEvent } from './useRoomConnection';
import type { PublicTableState } from '../../shared/types/protocol';

/**
 * Deal, flip and show sounds, and what the player feels with them, from the difference between two states, in one place for every layout.
 * Seat actions (check to all-in, fold) and the pot win play from useSeatActionEvents, timed to the motion on the table.
 * `felt`: off where a hand is only shown.
 */
export function useTableSounds(state: PublicTableState | null, mySeatIndex: number | null, emojiEvents: EmojiEvent[], emojiOn: boolean, felt = true) {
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
      const play = () => {
        soundEngine.play(cue.name, { gain: cue.gain });
        if (felt && cue.feel) feel(cue.feel);
      };
      if (cue.at <= 0) play();
      else cueTimers.current.push(window.setTimeout(play, cue.at));
    }
    const alone = felt && tableStateFeel(p, state, mySeatIndex);
    if (alone) feel(alone);
  }, [state, mySeatIndex, felt]);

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
