import { germanHandLabel } from '../../shared/utils/handNames';
import { evaluateHand } from '../../shared/engine/pokerEngine';
import type { CardCode, HandLogEntry } from '../../shared/types/protocol';

/** "Sora", "Sora und Mara", "Sora, Mara und Tom". */
function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} und ${list[list.length - 1]}`;
}

/**
 * One calm line for the status area once a hand is decided: who wins and with what.
 *   one winner               "Sora gewinnt · Zwei Paare"      (own win: "Du gewinnst · Zwei Paare")
 *   win without showdown     "Sora gewinnt"
 *   tied hands, several      "Geteilter Pot · Sora und Mara · Straße"
 *   main pot and side pots   "Sora und Mara gewinnen"         (with the viewer: "Du und Kai gewinnt")
 *   the board came twice     "Erst gewinnt Sora, dann Mara"  (the same one: "Sora gewinnt beide Male")
 * A player who wins several pots (main and side pot) is named once.
 *
 * A split pot is only named when the winners' tabled hands are really equal (same score from their own cards and
 * the board). The same hand category alone proves nothing: aces win the main pot and kings the side pot, both with
 * "Pair". Without tabled cards for every winner the line never claims a split.
 */
export type WinnerLineLog = Pick<HandLogEntry, 'winners'> & Partial<Pick<HandLogEntry, 'twice' | 'board' | 'revealedHands' | 'revealedHoleCards'>>;

/** True when every winner tabled both cards and all of them hold exactly the same hand value. */
export function winnersTie(log: WinnerLineLog, playerIds: string[]): boolean {
  const board = log.board ?? [];
  if (playerIds.length < 2 || board.length < 3) return false;
  let first: number | null = null;
  for (const id of playerIds) {
    const cards = log.revealedHands?.find((r) => r.playerId === id)?.cards ?? log.revealedHoleCards?.[id];
    if (!cards || cards.length !== 2 || cards.some((c) => !c)) return false;
    const score = evaluateHand([...(cards as CardCode[]), ...board]).score;
    if (first === null) first = score;
    else if (score !== first) return false;
  }
  return true;
}

export function winnerLine(log: WinnerLineLog | null, heroPlayerId: string | null): string | null {
  if (!log) return null;
  const byId = new Map<string, { name: string; hand?: string; amount: number }>();
  for (const w of log.winners) {
    if (w.amount <= 0) continue;
    const e = byId.get(w.playerId);
    if (e) e.amount += w.amount;
    else byId.set(w.playerId, { name: w.playerId === heroPlayerId ? 'Du' : w.name, hand: w.handName, amount: w.amount });
  }
  const list = [...byId.values()];
  if (list.length === 0) return null;
  if (log.twice) {
    const { first, second } = log.twice;
    const called = (ids: string[], du: string) => ids.map((id) => (id === heroPlayerId ? du : byId.get(id)?.name ?? ''));
    if (list.length === 1) return `${list[0].name} ${list[0].name === 'Du' ? 'gewinnst' : 'gewinnt'} beide Male`;
    const verb = first.includes(heroPlayerId ?? '') ? (first.length > 1 ? 'gewinnt' : 'gewinnst') : first.length > 1 ? 'gewinnen' : 'gewinnt';
    return `Erst ${verb} ${names(called(first, 'du'))}, dann ${names(called(second, 'du'))}`;
  }
  const hand = (h?: string) => (h ? germanHandLabel(h) : null);
  if (list.length === 1) {
    const w = list[0];
    const h = hand(w.hand);
    return `${w.name} ${w.name === 'Du' ? 'gewinnst' : 'gewinnt'}${h ? ` · ${h}` : ''}`;
  }
  const who = names(list.map((w) => w.name));
  if (winnersTie(log, [...byId.keys()])) {
    const h = hand(list[0].hand);
    return `Geteilter Pot · ${who}${h ? ` · ${h}` : ''}`;
  }
  return `${who} ${byId.has(heroPlayerId ?? '') ? 'gewinnt' : 'gewinnen'}`;
}
