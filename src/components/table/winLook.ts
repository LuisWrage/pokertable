/** How loud a seat says that it has won: the own pot in full, stolen blinds small, and somebody else's one step quieter. */
export type WinLook = 'own' | 'own-small' | 'other';

/** Up to this many big blinds a gain is small change: the blinds, and a limp at most. */
const SMALL_WIN_BB = 3;

export const winLook = (isMe: boolean, net: number | undefined, bigBlind: number): WinLook => {
  if (!isMe) return 'other';
  return net !== undefined && net <= SMALL_WIN_BB * bigBlind ? 'own-small' : 'own';
};
