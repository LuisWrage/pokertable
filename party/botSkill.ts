import { decideBotAction, detectDraws, legalizeBotAction, type BotDecision, type BotDecisionContext, type Rng } from '../shared/engine/botBrain';
import type { TierId } from '../shared/competitive/tiers';
import { balancing } from './config/balancing.config';

const tuning = balancing.botSkill;
type Band = 'low' | 'middle' | 'high';
export interface Skill { band: Band; loose: boolean }

export function skillFor(tier: TierId | undefined, rng: Rng, verifiedElo?: number): Skill {
  const band = verifiedElo === undefined || !Number.isFinite(verifiedElo) ? tier ? tuning.tableBand[tier] : 'low'
    : verifiedElo < tuning.elo.middle ? 'low' : verifiedElo < tuning.elo.high ? 'middle' : 'high';
  return { band, loose: rng() < tuning[band].loose };
}

/** One skill roll per visit. Never inspect the deck, other seats' cards or a player's account. */
export function practiceMove(ctx: BotDecisionContext, skill: Skill, rng: Rng): BotDecision {
  const cfg = tuning[skill.band];
  // Retain positional ranges and draw/pot-odds play. Avoid the most passive archetype at solid seats.
  const base = decideBotAction(!skill.loose && ctx.style === 'calling-station' ? {...ctx, style:'tag'} : ctx, rng);
  if (!skill.loose) return base;
  const price = Math.max(0, ctx.currentHighBet - ctx.currentBet);
  const pot = Math.max(ctx.bigBlind, ctx.pot);
  const pressure = price / (pot + price);
  const respect = 1 - Math.min(1, pressure * 2) * cfg.foldEquityRespect;
  const pre = ctx.street === 'preflop';
  let wish = base;
  if (base.action === 'fold' && ctx.raisesThisStreet < 2 && price <= Math.min(ctx.stack * .35, ctx.bigBlind * 12)) {
    const draw = !pre && ctx.street !== 'river' && detectDraws(ctx.holeCards, ctx.board).outs > 0;
    const chance = pre ? cfg.enterWeak : draw ? cfg.chaseDraw : cfg.callWithAirChance;
    if (rng() < chance * respect) wish = {action:'call', weight:'standard'};
  }
  if (base.action === 'check' && !pre && ctx.canRaise && rng() < cfg.bluffFrequency / Math.max(1, ctx.playersInHand - 1)) {
    wish = {action:'bet', amount:Math.round(pot * (.35 + rng() * .6)), weight:'aggressive'};
  }
  if (wish.amount && wish.amount < ctx.currentBet + ctx.stack && rng() < cfg.chaosNoise) {
    const size = rng() < .5 ? .52 : 1.65;
    wish = {...wish, amount:ctx.currentHighBet + Math.round((wish.amount - ctx.currentHighBet) * size)};
  }
  return legalizeBotAction(wish, ctx);
}
