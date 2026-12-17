import { germanHandLabel } from '../components/hud/handReadoutText';
import type { HandLogEntry } from '../types/protocol';

/** "Sora", "Sora und Mara", "Sora, Mara und Tom". */
function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} und ${list[list.length - 1]}`;
}

/**
 * One calm line for the status area once a hand is decided: who wins and with what.
 *   one winner               "Sora gewinnt · Zwei Paare"      (own win: "Du gewinnst · Zwei Paare")
 *   win without showdown     "Sora gewinnt"
 *   same hand, several       "Geteilter Pot · Sora und Mara · Straße"
 *   side pots, other hands   "Sora und Mara gewinnen"
 * A player who wins several pots (main and side pot) is named once. Reads `log.winners` only.
 */
export function winnerLine(log: Pick<HandLogEntry, 'winners'> | null, heroPlayerId: string | null): string | null {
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
  const hand = (h?: string) => (h ? germanHandLabel(h) : null);
  if (list.length === 1) {
    const w = list[0];
    const h = hand(w.hand);
    return `${w.name} ${w.name === 'Du' ? 'gewinnst' : 'gewinnt'}${h ? ` · ${h}` : ''}`;
  }
  const who = names(list.map((w) => w.name));
  const sameHand = list.every((w) => w.hand && w.hand === list[0].hand);
  if (sameHand) return `Geteilter Pot · ${who} · ${hand(list[0].hand)}`;
  return `${who} gewinnen`;
}
