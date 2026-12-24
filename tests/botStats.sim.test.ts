import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDecision, BotDecisionContext, Rng } from '../shared/engine/botBrain';
import type { Skill } from '../party/botSkill';

const log: Array<{ band: string; loose: boolean; street: string; action: string; hand: string; raises: number; price: number }> = [];
let currentHand = () => '';
vi.mock('../party/botSkill', async (orig) => {
  const m = await orig<typeof import('../party/botSkill')>();
  return { ...m, practiceMove(ctx: BotDecisionContext, skill: Skill, rng: Rng): BotDecision {
    const d = m.practiceMove(ctx, skill, rng);
    log.push({ band: skill.band, loose: skill.loose, street: ctx.street, action: d.action, hand: currentHand(), 
      raises: ctx.raisesThisStreet, price: Math.max(0, ctx.currentHighBet - ctx.currentBet) });
    return d;
  } };
});
const { PokerTable } = await import('../party/pokerTable');
const { createSeededRng } = await import('../shared/engine/botBrain');
const { createShuffledDeck } = await import('../shared/engine/pokerEngine');

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const TIERS: Array<[string, number]> = [['BASALT', 1500], ['AIZOME', 3750], ['HINOKI', 15000], ['SHOGUN', 37500]];
/** Opt-in measurement (about 2-3 min): BOT_STATS=1 npx vitest run tests/botStats.sim.test.ts --silent=false */
it.skipIf(!process.env.BOT_STATS)('bot stats per tier', async () => {
  const out: Record<string, unknown> = {};
  for (const [tier, buyIn] of TIERS) {
    log.length = 0;
    for (let seed = 1; seed <= Number(process.env.BOT_STATS_SEEDS ?? 3); seed++) {
      const rand = createSeededRng(seed + 77);
      const table = new PokerTable({ roomCode: `COMP-${tier}-SIM${seed}X`,
        deckFactory: () => { const d = createShuffledDeck().sort(); for (let i=d.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[d[i],d[j]]=[d[j]!,d[i]!];} return d; },
        botRng: createSeededRng(seed * 31), timings: { botThinkMs: 5, botArrivalMs: 0, autoStartDelayMs: 20, showWindowMs: 20, showdownHoldMs: 20, runoutStepMs: 5 },
        transport: { send() {} } });
      currentHand = () => table.debugServerState().handId + '@' + seed;
      await table.connect('a');
      await table.handleRaw('a', JSON.stringify({ type:'seat:join', seatIndex:0, name:'Obs', competitive:{ buyIn, strikesInLast24h:0, currentRp:100 } }));
      await table.handleRaw('a', JSON.stringify({ type:'seat:sitOut', sittingOut: true }));
      await vi.advanceTimersByTimeAsync(12 * 60_000);
      table.dispose();
    }
    // per (hand, bot): we only know decisions; approximate seat by sequence -> use band+loose buckets
    const pre = log.filter(l => l.street === 'preflop');
    const byLoose = (loose: boolean) => {
      const p = pre.filter(l => l.loose === loose), all = log.filter(l => l.loose === loose);
      const unopened = p.filter(l => l.price > 0);
      const vol = unopened.filter(l => ['call','raise','bet','allin'].includes(l.action)).length;
      const raise = unopened.filter(l => ['raise','bet','allin'].includes(l.action)).length;
      const post = all.filter(l => l.street !== 'preflop');
      const agg = post.filter(l => ['raise','bet','allin'].includes(l.action)).length, calls = post.filter(l => l.action === 'call').length;
      const facing = post.filter(l => l.price > 0);
      return { decisions: all.length, preflopFacing: unopened.length, enterPct: +(100*vol/Math.max(1,unopened.length)).toFixed(1),
        raisePct: +(100*raise/Math.max(1,unopened.length)).toFixed(1), postAF: +(agg/Math.max(1,calls)).toFixed(2),
        foldToBetPct: +(100*facing.filter(l=>l.action==='fold').length/Math.max(1,facing.length)).toFixed(1) };
    };
    const hands = new Set(log.map(l => l.hand)).size;
    out[tier] = { hands, band: [...new Set(log.map(l=>l.band))], loose: byLoose(true), solid: byLoose(false),
      loosePct: +(100*log.filter(l=>l.loose).length/Math.max(1,log.length)).toFixed(1) };
  }
  console.log(JSON.stringify(out, null, 1));
  expect(Object.keys(out)).toHaveLength(4);
}, 600000);
