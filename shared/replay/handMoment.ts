import { evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';
import { fmtInt } from '../utils/format';
import { handInSentence } from '../utils/handNames';
import type { HandReplay, ReplaySeat } from './handReplay';

/** A pot of so many big blinds is one to tell about. */
const BIG_POT_BB = 100;

type MomentKind = 'monster' | 'river' | 'knockout' | 'bluff' | 'bigPot';

export interface HandMoment {
  kind: MomentKind;
  sentence: string;
}

const FULL_HOUSE = 6;

const bothCards = (s: ReplaySeat): CardCode[] | null => (s.cards?.every((c) => c !== null) ? s.cards : null);

function facts(r: HandReplay) {
  const me = r.seats.find((s) => s.seat === 0)!;
  const folded = new Set(r.actions.filter((a) => a.action === 'fold').map((a) => a.seat));
  const paid = new Map(r.seats.map((s) => [s.seat, 0]));
  const add = (seat: number, chips: number) => paid.set(seat, paid.get(seat)! + chips);
  const startOf = (seat: number) => r.seats.find((s) => s.seat === seat)!.stack;
  add(r.sbSeat, Math.min(r.sb, startOf(r.sbSeat)));
  add(r.bbSeat, Math.min(r.bb, startOf(r.bbSeat)));
  for (const a of r.actions) add(a.seat, a.chips);
  if (r.back) add(r.back.seat, -r.back.chips);
  const wonBy = (seat: number) => r.wins.filter((w) => w.seat === seat).reduce((n, w) => n + w.chips, 0);
  const net = wonBy(0) - paid.get(0)!;
  return {
    me, folded, net,
    showdown: r.seats.length - folded.size > 1,
    pot: [...paid.values()].reduce((a, b) => a + b, 0),
    /** Lost the last chips in this hand. */
    out: r.seats.filter((s) => s.seat !== 0 && s.stack === paid.get(s.seat) && wonBy(s.seat) === 0),
  };
}

/** Chips seat 0 won or lost. */
export const netOf = (r: HandReplay): number => facts(r).net;
export const potOf = (r: HandReplay): number => facts(r).pot;

/**
 * What makes this hand worth sharing for the player on seat 0, and how to say it. Null: a hand like many others. Only what
 * the replay holds goes into the sentence, so a hidden hand stays hidden.
 */
export function momentOf(r: HandReplay): HandMoment | null {
  const { me, folded, net, showdown, pot, out } = facts(r);
  if (folded.has(0)) return null;
  const won = net > 0;
  const hole = bothCards(me);
  const on = (board: CardCode[]) => (hole && board.length >= 3 ? evaluateHand([...hole, ...board]) : null);
  const [once, first] = [on(r.board), r.twice ? on(r.twice.board) : null];
  // The board came twice: the better of the two hands is the one to tell.
  const own = first && first.score > once!.score ? first : once;

  if (won && showdown && hole && own && r.board.length === 5 && !r.twice) {
    const others = r.seats.filter((s) => s.seat !== 0 && !folded.has(s.seat)).map(bothCards).filter((cards) => cards !== null);
    const beforeRiver = (cards: CardCode[]) => evaluateHand([...cards, ...r.board.slice(0, 4)]);
    const mine = beforeRiver(hole);
    if (others.some((cards) => beforeRiver(cards).score > mine.score)) {
      return { kind: 'river', sentence: own.category > mine.category ? `${me.name} trifft ${handInSentence(own.name).makes} am River` : `${me.name} dreht die Hand am River` };
    }
  }
  if (own && own.category >= FULL_HOUSE) {
    return { kind: 'monster', sentence: won ? `${me.name} gewinnt mit ${handInSentence(own.name).with}` : `${me.name} verliert mit ${handInSentence(own.name).with}` };
  }
  if (won && showdown && out.length) {
    return { kind: 'knockout', sentence: out.length === 1 ? `${me.name} schickt ${out[0].name} vom Tisch` : `${me.name} schickt ${out.length} Spieler vom Tisch` };
  }
  if (won && !showdown && me.open === 'after' && own && r.board.length === 5 && own.category === 0 && lastBetIsMine(r)) {
    return { kind: 'bluff', sentence: `${me.name} blufft alle raus` };
  }
  if (net !== 0 && pot >= BIG_POT_BB * r.bb) {
    return { kind: 'bigPot', sentence: `${me.name} ${won ? 'gewinnt' : 'verliert'} einen Pot von ${fmtInt(pot)}` };
  }
  return null;
}

function lastBetIsMine(r: HandReplay): boolean {
  const bet = r.actions.filter((a) => a.street === 'river' && ['bet', 'raise', 'allin'].includes(a.action)).at(-1);
  return bet?.seat === 0;
}

/** The one line about a hand: its moment, or who won it. */
export function sentenceOf(r: HandReplay): string {
  const moment = momentOf(r);
  if (moment) return moment.sentence;
  const names = [...new Set(r.wins.map((w) => w.seat))].map((seat) => r.seats.find((s) => s.seat === seat)!.name);
  if (names.length > 1) return `${names.slice(0, -1).join(', ')} und ${names.at(-1)} teilen den Pot`;
  const hand = r.wins[0]?.hand;
  return `${names[0] ?? 'Niemand'} gewinnt ${hand ? `mit ${handInSentence(hand).with}` : 'ohne Showdown'}`;
}
