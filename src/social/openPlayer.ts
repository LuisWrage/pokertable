import type { Box } from './placeWindow';
import type { PlayerRef } from '../../shared/social/types';

/** Whose window is open, and what was tapped for it. */
export interface OpenPlayer {
  /** Tells two players on the same screen apart. */
  id: string;
  who: PlayerRef;
  name: string;
  anchor: Box;
}

/** Opens the window, or closes it when it is this player's already. */
export const togglePlayer = (now: OpenPlayer | null, next: OpenPlayer): OpenPlayer | null => (now?.id === next.id ? null : next);
