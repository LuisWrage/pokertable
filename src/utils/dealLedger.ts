import { useCallback, useEffect, useRef } from 'react';

/**
 * Remembers which deal / reveal events this page has already played, across layout changes. The portrait table,
 * the landscape table and the desktop table are different component trees: turning the phone unmounts one and
 * mounts another, and without this memory every card that is already lying on the table would be "dealt" again.
 *
 * A deal animation belongs to the event (this hand, this seat, this card), so it runs exactly once per page; a
 * card that is mounted again later is simply placed.
 */

const MAX = 600;
const played = new Set<string>();

export function dealPlayed(key: string): boolean {
  return played.has(key);
}

export function markDealPlayed(key: string): void {
  if (played.has(key)) return;
  played.add(key);
  if (played.size > MAX) {
    let drop = played.size - MAX + 100;
    for (const k of played) {
      if (drop-- <= 0) break;
      played.delete(k);
    }
  }
}

/** "Hole card `i` of this seat lies open": the phone turns it at the seat, the wide table throws it onto the felt. */
export const shownCardKey = (handId: string, seatIndex: number, i: number) => `shown:${handId}:${seatIndex}:${i}`;

/** Test hook. */
export function resetDealLedger(): void {
  played.clear();
}

/**
 * `isFresh(key)`: true when the event `key` has not been played on this page yet (animate it), false when it has
 * (place the card without animation). The answer is stable for the lifetime of the calling component, and the
 * event is recorded once the component has committed.
 */
export function useDealLedger(): (key: string) => boolean {
  const local = useRef(new Map<string, boolean>());
  const pending = useRef<string[]>([]);
  useEffect(() => {
    if (pending.current.length === 0) return;
    for (const k of pending.current) markDealPlayed(k);
    pending.current = [];
    if (local.current.size > 240) local.current = new Map([...local.current].slice(-120));
  });
  return useCallback((key: string) => {
    let fresh = local.current.get(key);
    if (fresh === undefined) {
      fresh = !played.has(key);
      local.current.set(key, fresh);
      pending.current.push(key);
    }
    return fresh;
  }, []);
}
