import { bundleItems, bundlePhase, bundles } from '../src/config/catalog.config';
import {
  BADGE_IDS, CHIP_SKIN_IDS, DECK_IDS, FRAME_IDS, THROW_IDS, TITLE_IDS, WIN_IDS,
  canEquip, equipBundle, throwItemId, type CosmeticLoadout,
} from '../src/cosmetics/loadout';
import { createSeededRng, type Rng } from '../src/engine/botBrain';
import { getRankForRp } from '../src/competitive/tiers';
import { seasonFieldAt } from '../src/competitive/seasonField';
import { rimOf } from '../src/challenges/keepsakes';
import { seededRandom } from '../src/utils/seededRandom';
import { balancing } from './config/balancing.config';
import { rankPointsAbove, rankPointsOf } from './social/persona';

/**
 * What bots wear at the table (luis, 2026-12-21: "manche krass und manche weniger krass, manche nur 1"). Every bot
 * gets one fixed look for its whole stay: nothing, one piece, a few pieces, or a whole set plus extras. Bots only
 * wear what a player can wear today (plus the week-pass frame for the pass-holder look), so a bot never shows a
 * piece nobody can get yet, and seasonal pieces appear only while their season runs.
 */
export type LookLevel = 'none' | 'one' | 'few' | 'full';

/** The inventory tier of a bot profile decides how much it wears (shares in balancing.profiles.inventoryPct). */
export const LOOK_LEVEL: Record<'base' | 'emotes' | 'skinOrFrame' | 'regular' | 'pass', LookLevel> = {
  base: 'none', emotes: 'one', skinOrFrame: 'one', regular: 'few', pass: 'full',
};

/** The table slots a bot can fill. Background stays in the own view, stickers live in the tray. */
export type LookSlot = 'frame' | 'deck' | 'chips' | 'throw' | 'badge' | 'title' | 'win';

/** How often a slot is picked for a one-piece or few-piece look: the pieces you see all the time come first. */
const SLOT_WEIGHT: Record<LookSlot, number> = { frame: 3, deck: 3, chips: 3, throw: 1, badge: 1, title: 1, win: 1 };

const PASS_FRAME = 'frame_weekpass_gold';

/** Pieces of each slot that can be worn at `now` (value = what goes into the loadout). */
export function wearableBySlot(now: number): Record<LookSlot, string[]> {
  const ok = (id: string) => canEquip(id, now);
  return {
    frame: FRAME_IDS.filter(ok),
    deck: DECK_IDS.filter(ok),
    chips: CHIP_SKIN_IDS.filter(ok),
    throw: THROW_IDS.filter((t) => t !== 'tomato' && ok(throwItemId(t))),
    badge: BADGE_IDS.filter(ok),
    title: TITLE_IDS.filter(ok),
    win: WIN_IDS.filter(ok),
  };
}

function pick<T>(list: readonly T[], rng: Rng): T | undefined {
  return list.length ? list[Math.min(list.length - 1, Math.floor(rng() * list.length))] : undefined;
}

function pickSlots(count: number, pool: Record<LookSlot, string[]>, rng: Rng): LookSlot[] {
  const open = (Object.keys(SLOT_WEIGHT) as LookSlot[]).filter((s) => pool[s].length);
  const out: LookSlot[] = [];
  while (out.length < count && open.length) {
    let target = rng() * open.reduce((sum, s) => sum + SLOT_WEIGHT[s], 0);
    let i = open.findIndex((s) => (target -= SLOT_WEIGHT[s]) < 0);
    if (i < 0) i = open.length - 1;
    out.push(open.splice(i, 1)[0]!);
  }
  return out;
}

function put(look: CosmeticLoadout, slot: LookSlot, value: string): void {
  (look as Record<string, string>)[slot] = value;
}

/** Table slots only: stickers and the floor of a set stay out of the seat. */
function tableSlots(l: CosmeticLoadout): CosmeticLoadout {
  const { emotes: _e, background: _b, tableSkin: _t, ...rest } = l;
  return rest;
}

export function botLook(level: LookLevel, rng: Rng, now: number): CosmeticLoadout {
  if (level === 'none') return {};
  const pool = wearableBySlot(now);
  if (level === 'one' || level === 'few') {
    const look: CosmeticLoadout = {};
    const count = level === 'one' ? 1 : 2 + Math.floor(rng() * 2);
    for (const slot of pickSlots(count, pool, rng)) put(look, slot, pick(pool[slot], rng)!);
    return look;
  }
  // Full: a whole set that is on sale now, then the visible slots it leaves open, sometimes the gold pass frame.
  const sets = bundles.filter((b) => b.kind === 'set' && bundlePhase(b.id, now) !== 'upcoming' && bundlePhase(b.id, now) !== 'ended');
  const set = pick(sets, rng);
  const look = tableSlots(set ? equipBundle({}, bundleItems(set.id), now).loadout : {});
  if (rng() < 0.4) look.frame = PASS_FRAME;
  for (const slot of ['frame', 'deck', 'chips', 'win'] as const) {
    if (!look[slot] && pool[slot].length) put(look, slot, pick(pool[slot], rng)!);
  }
  if (!look.throw && rng() < 0.5 && pool.throw.length) put(look, 'throw', pick(pool.throw, rng)!);
  return look;
}

/** 32-bit FNV-1a: a fixed seed from a name or id, so a look never draws from the table's own random stream. */
export function lookSeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Share of simulated players who show the rim of their league; the others keep the hinoki. */
const RIM_SHARE = 0.6;

/** The league rim of somebody who stands for a person: the league their player window and the Rangliste show. */
export function rimForPersona(name: string, now: number, unlockRp: number): Pick<CosmeticLoadout, 'rim'> {
  const listed = rankPointsOf(name, now);
  const rp = listed ?? rankPointsAbove(name, unlockRp);
  if (!rp || seededRandom(`rim:${name.toLowerCase()}`)() >= RIM_SHARE) return {};
  const place = listed === null ? null : 1 + seasonFieldAt(now).filter((p) => p.rp > listed).length;
  return { rim: rimOf(getRankForRp(rp, place).id) };
}

const TIER_ORDER = ['base', 'emotes', 'skinOrFrame', 'regular', 'pass'] as const;

/**
 * The look of a bot sitting down. A regular (fixed name) always wears the same look, drawn from its name, like a
 * person who comes back in the same clothes; any other bot gets the level of its profile and pieces of its own.
 */
export function lookForBot(
  opts: { name: string; playerId: string; regular: boolean; tier: keyof typeof LOOK_LEVEL; explicit?: boolean },
  now: number,
): CosmeticLoadout {
  const look = drawLook(opts, now);
  // A marked bot shows its BOT label where a title would stand, so it carries no title.
  if (opts.explicit) delete look.title;
  return look;
}

function drawLook(opts: { name: string; playerId: string; regular: boolean; tier: keyof typeof LOOK_LEVEL }, now: number): CosmeticLoadout {
  const pct = balancing.profiles.inventoryPct;
  if (!opts.regular) return botLook(LOOK_LEVEL[opts.tier], createSeededRng(lookSeed(opts.playerId)), now);
  const rng = createSeededRng(lookSeed(`regular:${opts.name.toLowerCase()}`));
  let target = rng() * TIER_ORDER.reduce((sum, t) => sum + pct[t], 0);
  const tier = TIER_ORDER.find((t) => (target -= pct[t]) < 0) ?? 'base';
  return botLook(LOOK_LEVEL[tier], rng, now);
}
