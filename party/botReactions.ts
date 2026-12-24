import type { CardCode } from '../shared/types/protocol';
import type { HandLogEntry } from '../shared/types/protocol';
import { evaluateHand } from '../shared/engine/pokerEngine';
import { randomFrom } from '../shared/utils/seededRandom';
import { type Rng } from '../shared/engine/botBrain';
import type { Profile, Reaction } from './botProfile';
import { balancing } from './config/balancing.config';

const rules = balancing.reactions;
export function potReaction(chips: number, bb: number): Reaction {
  if (chips < rules.smallBelowBB * bb) return 'smallPot';
  return chips >= rules.bigFromBB * bb ? 'bigPot' : 'mediumPot';
}

/** Publicly shown river bluff only. Never inspect a muck or a private hand. */
export function shownBluff(log: HandLogEntry, playerId: string): boolean {
  const shown = log.revealedHoleCards?.[playerId];
  if (!shown?.[0] || !shown[1] || log.board.length !== 5 || log.winners.length !== 1 ||
      log.winners[0].playerId !== playerId || log.winners[0].handName) return false;
  const lastBet = log.actions.filter(a => a.street === 'river' && ['bet','raise','allin'].includes(a.action)).at(-1);
  return lastBet?.playerId === playerId && log.actions.at(-1)?.action === 'fold' &&
    evaluateHand([shown[0], shown[1], ...log.board]).category === 0;
}

/** Only after a heads-up showdown. Rebuild unknown cards from public facts, never the room deck.
 * Exact on turn and flop. Preflop uses a conservative estimate to bound worker CPU. */
export function lostAsFavorite(loser: CardCode[], winner: CardCode[], boardAtLock: CardCode[]): boolean {
  if (loser.length !== 2 || winner.length !== 2 || ![0, 3, 4].includes(boardAtLock.length)) return false;
  const known = new Set([...loser, ...winner, ...boardAtLock]);
  if (known.size !== 4 + boardAtLock.length) return false;
  const unseen: CardCode[] = [];
  for (const rank of '23456789TJQKA') for (const suit of 'CDHS') {
    const card = (rank + suit) as CardCode;
    if (!known.has(card)) unseen.push(card);
  }
  let points = 0, outcomes = 0;
  function tally(rest: CardCode[]) {
    const board = [...boardAtLock, ...rest];
    const a = evaluateHand([...loser, ...board]).score;
    const b = evaluateHand([...winner, ...board]).score;
    points += a > b ? 1 : a === b ? 0.5 : 0;
    outcomes++;
  }
  if (boardAtLock.length === 4) {
    for (const card of unseen) tally([card]);
  } else if (boardAtLock.length === 3) {
    for (let i = 0; i < unseen.length; i++) for (let j = 0; j < i; j++) tally([unseen[i], unseen[j]]);
  } else {
    const random = randomFrom(3702);
    for (let n = 0; n < 320; n++) {
      const pool = [...unseen];
      tally(Array.from({ length: 5 }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]));
    }
  }
  return points / outcomes > rules.losingEquityAbovePct / 100 + (boardAtLock.length ? 0 : .06);
}

export function reactionDelay(event: Reaction, rng: Rng) {
  const d = event === 'joined' || event === 'welcome' ? rules.joinDelayMs : rules.delayMs;
  const normal = Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());
  return Math.round(Math.max(d.min, Math.min(d.max, d.mean + normal * d.sigma)));
}

/** Answer to an emote, by what was sent. Teasing replies to sweat/salt/skull, mirrored joy otherwise. */
const REPLIES: Record<string, readonly string[]> = {
  laugh: ['laugh', 'laugh', 'cool'], clap: ['clap', 'clap', 'cool'], fire: ['fire', 'clap', 'cool'],
  cool: ['cool', 'clap'], sweat: ['laugh', 'sweat', 'thinking'], thinking: ['thinking', 'laugh'],
  salt: ['laugh', 'salt', 'sweat'], skull: ['laugh', 'skull', 'sweat'],
};

// Only existing in-game art. Draft catalog rights do not create purchases.
export function planReaction(event: Reaction, p: Profile, rng: Rng, about?: string) {
  if (rng() * 100 >= rules.pct[event][p.archetype]) return null;
  switch (event) {
    case 'joined': return rng() * 100 < rules.joinedConditionalPct.hello ? 'clap' : 'thinking';
    case 'welcome': return rng() < 0.7 ? 'clap' : 'cool';
    case 'emoteReply': {
      const options = REPLIES[about ?? ''] ?? ['clap'];
      const pick = options[Math.min(options.length - 1, Math.floor(rng() * options.length))]!;
      return pick === 'fire' && !p.items.has('emote_koi_splash') ? 'clap' : pick;
    }
    case 'smallPot': return 'cool';
    case 'mediumPot': return rng() < 0.5 ? 'cool' : 'clap';
    case 'bigPot': return p.items.has('emote_koi_splash') ? 'fire' : 'clap';
    case 'badBeat': return rng() * 100 < rules.badBeatThrowConditionalPct[p.archetype] ? 'tomato' : 'sweat';
    case 'bluffShown': return p.items.has('emote_fox_smirk') ? 'laugh' : 'thinking';
    case 'hit': return 'sweat';
  }
}

export class ReactionBudget {
  private lastAt = -Infinity;
  private hand = -1;
  private count = 0;

  allow(p: Profile, hand: number, now: number) {
    return now - p.lastAt >= rules.minSeconds * 1000 && p.hands - p.lastHand >= rules.minHands &&
      now - this.lastAt >= rules.tableGapSeconds * 1000 && (this.hand !== hand || this.count < rules.perHand);
  }

  take(p: Profile, hand: number, now: number, throwing: boolean) {
    if (!this.allow(p, hand, now) || (throwing && p.hands - p.lastThrow < rules.throwWindowHands)) return false;
    this.count = this.hand === hand ? this.count + 1 : 1;
    this.hand = hand;
    this.lastAt = p.lastAt = now;
    p.lastHand = p.hands;
    if (throwing) p.lastThrow = p.hands;
    return true;
  }
}

/**
 * What a fold-win winner held, judged from its own cards and the board at the end: 'bluff' (high card after the
 * flop, or a weak unpaired hand preflop), 'strong' (trips or better, or JJ+/AK preflop) or null (nothing worth
 * showing). Only the winner's own cards are read; no other private card is touched.
 */
export function foldWinShowKind(hole: CardCode[], board: CardCode[]): 'bluff' | 'strong' | null {
  if (hole.length !== 2) return null;
  const rank = (c: CardCode) => '23456789TJQKA'.indexOf(c[0]!);
  const [a, b] = [rank(hole[0]!), rank(hole[1]!)].sort((x, y) => y - x) as [number, number];
  if (board.length < 3) {
    if ((a === b && a >= 9) || (a === 12 && b === 11)) return 'strong';
    return a !== b && a < 9 && hole[0]![1] !== hole[1]![1] ? 'bluff' : null;
  }
  const category = evaluateHand([...hole, ...board]).category;
  if (category >= 3) return 'strong';
  return category === 0 ? 'bluff' : null;
}
