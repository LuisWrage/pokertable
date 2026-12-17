import type { CardCode } from '../types/protocol';

/**
 * The hero's own folded pair of the running hand, remembered above the layout switch.
 *
 * Portrait, landscape and desktop are different component trees; turning the phone unmounts one and mounts
 * another. Each used to keep "my cards before the fold" in its own ref, so after a rotation the new tree knew
 * nothing: the muck pile and the private peek were gone although the same hand was still running.
 *
 * This is page memory only. It is bound to table, own player identity, seat and hand; any other key replaces it.
 * Nothing here is sent, stored or logged, and it never holds another player's cards. After a reload the server
 * hands a folded seat no cards, so there is nothing to remember and nothing is invented.
 *
 * "The pair lies in the muck" (`landed`) is kept apart from "throw it now": a tree that mounts into an already
 * folded hand places the pile at once, without a second throw or sound.
 */

export interface HeroMuckKey {
  roomCode: string;
  playerId: string;
  seatIndex: number;
  handId: string;
}

interface Entry {
  key: string;
  cards: CardCode[];
  landed: boolean;
}

let entry: Entry | null = null;

export function heroMuckKey(k: HeroMuckKey): string {
  return `${k.roomCode}|${k.playerId}|${k.seatIndex}|${k.handId}`;
}

/** Called while the hero holds live cards: the pair of this hand (replaces any older hand / seat / table). */
export function rememberHeroHand(k: HeroMuckKey, cards: readonly CardCode[]): void {
  if (cards.length < 2) return;
  const key = heroMuckKey(k);
  if (entry && entry.key === key && entry.cards[0] === cards[0] && entry.cards[1] === cards[1]) return;
  entry = { key, cards: cards.slice(0, 2), landed: false };
}

/** The hero's pair of exactly this hand at this seat, or null (other hand, other seat, reload). */
export function heroHandOf(k: HeroMuckKey): CardCode[] | null {
  return entry && entry.key === heroMuckKey(k) ? entry.cards : null;
}

/** The fold throw of this hand has been played (or skipped): from now on the pile simply lies there. */
export function markHeroMuckLanded(k: HeroMuckKey): void {
  if (entry && entry.key === heroMuckKey(k)) entry.landed = true;
}

export function heroMuckLanded(k: HeroMuckKey): boolean {
  return !!entry && entry.key === heroMuckKey(k) && entry.landed;
}

/** Drop whatever does not belong to `k` (called on every table state; cheap). */
export function keepOnlyHeroHand(k: HeroMuckKey | null): void {
  if (!entry) return;
  if (!k || entry.key !== heroMuckKey(k)) entry = null;
}

/** Test hook. */
export function resetHeroMuck(): void {
  entry = null;
}
