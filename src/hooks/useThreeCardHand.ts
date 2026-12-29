import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { LAY_DOWN_S } from '../config/cardMotion';
import type { CardCode, ClientMessage, PublicSeatState, PublicTableState } from '../../shared/types/protocol';
import { markDealPlayed } from '../utils/dealLedger';
import { feel } from '../utils/feel';

/** The server has not answered: the card comes back, so it can be laid down again. */
const ANSWER_MS = 2500;

/** The own three cards, from the deal until the two that stay lie in their places. */
export interface ThreeCardHand {
  cards: readonly CardCode[];
  /** The card that was laid down, null while the player still chooses. */
  gone: number | null;
  /** The player may choose now. */
  open: boolean;
  layDown: (index: 0 | 1 | 2) => void;
}

export function useThreeCardHand(state: PublicTableState | null, me: PublicSeatState | null, send: (msg: ClientMessage) => void): ThreeCardHand | null {
  const handId = state?.handId ?? '';
  const hole = me && me.status !== 'folded' ? me.holeCards : null;
  const [held, setHeld] = useState<{ handId: string; cards: readonly CardCode[] } | null>(null);
  const [pick, setPick] = useState<{ handId: string; index: number } | null>(null);
  const [settled, setSettled] = useState('');
  if (hole?.length === 3 && held?.handId !== handId) setHeld({ handId, cards: hole });

  const cards = held?.handId === handId && settled !== handId && hole ? held.cards : null;
  // The server's word counts: when the time ran out it may have been another card than the one just tapped.
  const taken = cards && hole?.length === 2 ? cards.findIndex((c) => !hole.includes(c)) : -1;
  const isTaken = taken >= 0;
  const gone = isTaken ? taken : pick && pick.handId === handId ? pick.index : null;

  useEffect(() => {
    if (!isTaken || !hole) return;
    const seat = me?.seatIndex;
    const t = window.setTimeout(() => {
      // The pair that takes over lies there already: it is neither dealt nor turned again.
      hole.forEach((code, i) => {
        markDealPlayed(`hole:${handId}:${seat}:${i}`);
        markDealPlayed(`hole:${handId}:${seat}:${i}:${code}`);
      });
      setSettled(handId);
    }, LAY_DOWN_S * 1000);
    return () => window.clearTimeout(t);
    // oxlint-disable-next-line react/exhaustive-deps -- the two cards never change again within a hand
  }, [isTaken, handId, me?.seatIndex]);

  const waits = pick?.handId === handId && !isTaken;
  useEffect(() => {
    if (!waits) return;
    const t = window.setTimeout(() => setPick(null), ANSWER_MS);
    return () => window.clearTimeout(t);
  }, [waits]);

  const layDown = useCallback(
    (index: 0 | 1 | 2) => {
      soundEngine.play('cardFold');
      feel('place');
      setPick({ handId, index });
      send({ type: 'game:discard', handId, cardIndex: index });
    },
    [handId, send],
  );
  return cards ? { cards, gone, open: gone === null && !!state?.discard && !state.isPaused, layDown } : null;
}
