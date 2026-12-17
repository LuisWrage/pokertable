import { catalog, type ItemId } from '../src/config/catalog.config';
import { computeBotThinkDelayMs, legalizeBotAction, type BotDecision, type BotDecisionContext, type BotStyle, type Rng } from '../src/engine/botBrain';
import { balancing as cfg, inventoryWeights } from './config/balancing.config';
import { nameGroups } from './botNames';

const { profiles, publicTable } = cfg;
export type Archetype = keyof typeof profiles.stylePct;
export type Reaction = keyof typeof cfg.reactions.pct;

export function choose<T>(values: readonly T[], rng: Rng): T {
  return values[Math.min(values.length - 1, Math.floor(rng() * values.length))]!;
}

export function between([lo, hi]: readonly [number, number], rng: Rng) {
  return lo + Math.min(hi - lo, Math.floor(rng() * (hi - lo + 1)));
}

function weighted<T extends string>(weights: Record<T, number>, rng: Rng): T {
  const keys = Object.keys(weights) as T[];
  let target = rng() * keys.reduce((sum, k) => sum + weights[k], 0);
  for (const k of keys) if ((target -= weights[k]) < 0) return k;
  return keys[keys.length - 1];
}

/** Select from remaining buckets, respecting live names and the historical ledger. */
export function profileName(used: Set<string>, normalize: (s: string) => string, rng: Rng): string {
  // The pool holds thousands of names, so a few random draws almost always find a free one without
  // filtering the whole list; the exhaustive filter below only runs for a nearly full room or ledger.
  for (let attempt = 0; attempt < 24; attempt++) {
    const group = nameGroups[Number(weighted(Object.fromEntries(nameGroups.map((g, i) => [String(i), g.weight])), rng))];
    const name = choose(group.names, rng);
    if (!used.has(normalize(name))) return name;
  }
  const groups = nameGroups.map(g => ({ ...g, names: g.names.filter(n => !used.has(normalize(n))) }))
    .filter(g => g.names.length);
  if (groups.length) {
    const group = weighted(Object.fromEntries(groups.map((g, i) => [String(i), g.weight])), rng);
    return choose(groups[Number(group)].names, rng);
  }
  // Alphabetic suffixes keep even a long-running room collision-free.
  const stem = choose(nameGroups[1].names, rng).slice(0, 7);
  for (let k = 0; ; k++) {
    let n = k, suffix = '';
    do { suffix = String.fromCharCode(97 + n % 26) + suffix; n = Math.floor(n / 26) - 1; } while (n >= 0);
    const candidate = stem + '_' + suffix;
    if (!used.has(normalize(candidate))) return candidate;
  }
}

const frames = ['frame_bamboo', 'frame_indigo_ink'] as const;
const badges = ['badge_origami', 'badge_tea_master'] as const;
const base = catalog.filter(x => x.isFreeBase).map(x => x.id);
const extras = catalog.filter(x => x.dailyEligible).map(x => x.id);

export function createProfile(rng: Rng, now: number, competitive: boolean, band: 'base' | 'lower' | 'upper' = 'base') {
  const archetype = weighted(profiles.stylePct, rng);
  const style: BotStyle = archetype === 'casual' ? 'calling-station' : archetype;
  const tier = weighted(inventoryWeights(band), rng);
  const items = new Set<ItemId>(base);
  const frame = tier === 'pass' ? 'frame_weekpass_gold' : tier === 'skinOrFrame' || tier === 'regular' ? choose(frames, rng) : undefined;
  if (frame) items.add(frame);
  if (tier === 'pass') {
    for (const i of catalog) if (i.weekPassIncluded && i.category === 'emote') items.add(i.id);
    items.add(Math.floor(now / 86400000) % 2 ? 'throw_gold_coin' : 'throw_sushi');
    if (between(profiles.extras.passBadges, rng) === 2) badges.forEach(b => items.add(b));
    else items.add(choose(badges, rng));
  }
  if (tier === 'regular') items.add(choose(badges, rng));
  if (tier === 'emotes' || tier === 'regular') {
    const count = between(tier === 'emotes' ? profiles.extras.emotes : profiles.extras.regular.emotes, rng);
    for (let i = 0; i < count; i++) items.add(choose(extras.filter(id => !items.has(id)), rng));
  }
  const limits = competitive ? profiles.simulation : profiles.casual;
  return {
    archetype, style, frame: frame as typeof frame, items, pace: 0.85 + rng() * 0.6, sizing: 0.9 + rng() * 0.2,
    hands: 0, handLimit: Math.min(between(publicTable.aiHands, rng), between(limits.hands, rng)),
    expiresAt: now + between(limits.lifetimeHours, rng) * 3600000,
    lastAt: -Infinity, lastHand: -Infinity, lastThrow: -Infinity,
  };
}
export type Profile = ReturnType<typeof createProfile>;

export function varyMove(move: BotDecision, ctx: BotDecisionContext, p: Profile, rng: Rng) {
  if (!move.amount || move.amount >= ctx.currentBet + ctx.stack || (move.action !== 'bet' && move.action !== 'raise')) return move;
  const base = ctx.currentHighBet;
  const increment = (move.amount - base) * p.sizing * (0.94 + 0.12 * rng());
  const step = Math.max(1, Math.floor(ctx.bigBlind / 2));
  return legalizeBotAction({ ...move, amount: base + Math.round(increment / step) * step }, ctx);
}

export function thinkMs(move: BotDecision, ctx: BotDecisionContext, p: Profile, remaining: number, rng: Rng) {
  const [min, max] = profiles.thinkMs;
  const base = computeBotThinkDelayMs(move, ctx.street, rng);
  const pressure = ctx.currentHighBet - ctx.currentBet >= 5 * ctx.bigBlind || move.weight === 'hard';
  const extra = pressure ? 500 + rng() * 1900 : rng() * 600;
  return Math.max(0, Math.min(remaining - 250, max, Math.max(min, Math.round((base + extra) * p.pace))));
}

export function shouldLeave(p: Profile, now: number, chips: number, bb: number, startingChips = 0) {
  return p.hands >= p.handLimit || now >= p.expiresAt || (chips > startingChips && chips >= publicTable.leaveAtBB * bb)
    || (publicTable.leaveOnBust && chips === 0);
}
