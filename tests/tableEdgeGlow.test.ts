import { describe, expect, it } from 'vitest';
import type { PublicSeatState, PublicTableState } from '../src/types/protocol';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EDGE_GLOW,
  MAX_LIVE_PULSES,
  PULSE_RISE_SHARE,
  STEADY_CUT_MS,
  STEADY_FADE_IN_MS,
  STEADY_FADE_MS,
  dropPulse,
  initEdgeGlowTracker,
  pushPulse,
  steadyGlow,
  stepEdgeGlow,
  type EdgeGlowTracker,
  type LivePulse,
  type PulseColor,
} from '../src/utils/tableEdgeGlow';

const HERO = 0;

const seat = (i: number, over: Partial<PublicSeatState> = {}): PublicSeatState => ({
  seatIndex: i,
  playerId: `p${i}`,
  name: `P${i}`,
  stack: 1000,
  currentBet: 0,
  totalCommitted: 0,
  status: 'active',
  isHost: i === 0,
  isConnected: true,
  hasCards: true,
  holeCards: null,
  ...over,
});

const table = (over: Partial<PublicTableState>): PublicTableState =>
  ({
    roomCode: 'CLUB-TEST1',
    config: { roomCode: 'CLUB-TEST1', mode: 'casual', maxSeats: 3, smallBlind: 10, bigBlind: 20, startingStack: 1000, turnTimerSec: 10, allowRabbitHunt: false, fillEmptySeatsWithBots: false },
    isPaused: false,
    handId: 'h1',
    actionSeq: 1,
    street: 'preflop',
    board: [],
    potTotal: 30,
    sidePots: [],
    dealerSeatIndex: 0,
    sbSeatIndex: 1,
    bbSeatIndex: 2,
    activeSeatIndex: 0,
    turnDeadlineTs: null,
    currentHighBet: 20,
    minRaiseTo: 40,
    seats: [seat(0), seat(1, { currentBet: 10, lastActionLabel: 'SB 10' }), seat(2, { currentBet: 20, lastActionLabel: 'BB 20' })],
    ledger: [],
    lastHandLog: null,
    pendingRebuys: [],
    ...over,
  }) as PublicTableState;

/** Runs a list of snapshots through the tracker like the component does; returns the pulse of every step. */
function run(states: PublicTableState[], hero: number | null = HERO): { pulses: Array<PulseColor | null>; tracker: EdgeGlowTracker } {
  let prev: PublicTableState | null = null;
  let tracker: EdgeGlowTracker | null = null;
  const pulses: Array<PulseColor | null> = [];
  for (const s of states) {
    const step = stepEdgeGlow(prev, s, hero, tracker);
    pulses.push(step.pulse);
    tracker = step.tracker;
    prev = s;
  }
  return { pulses, tracker: tracker! };
}

// Preflop, 3 seats: hero (seat 0, button) first to act, SB seat 1, BB seat 2.
const start = table({});
const heroLimps = table({
  actionSeq: 2, activeSeatIndex: 1, potTotal: 50,
  seats: [seat(0, { stack: 980, currentBet: 20, lastActionLabel: 'Call 20' }), seat(1, { currentBet: 10, lastActionLabel: 'SB 10' }), seat(2, { currentBet: 20, lastActionLabel: 'BB 20' })],
});
const oppRaises = table({
  actionSeq: 3, activeSeatIndex: 2, potTotal: 100, currentHighBet: 60, minRaiseTo: 100,
  seats: [seat(0, { stack: 980, currentBet: 20, lastActionLabel: 'Call 20' }), seat(1, { stack: 950, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(2, { currentBet: 20, lastActionLabel: 'BB 20' })],
});
const bbCallsRaise = table({
  actionSeq: 4, activeSeatIndex: 0, potTotal: 140, currentHighBet: 60, minRaiseTo: 100,
  seats: [seat(0, { stack: 980, currentBet: 20, lastActionLabel: 'Call 20' }), seat(1, { stack: 950, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(2, { stack: 960, currentBet: 60, lastActionLabel: 'Call 40' })],
});

describe('layer A: steady glow only while the local hero is on the clock', () => {
  it('blue when the hero is on the clock and can check', () => {
    expect(steadyGlow({ isHeroTurn: true, callAmount: 0 })).toBe('blue');
  });
  it('orange when the hero is on the clock and somebody has bet or raised', () => {
    expect(steadyGlow({ isHeroTurn: true, callAmount: 40 })).toBe('orange');
  });
  it('none while an opponent or bot is on the clock, whatever there is to call', () => {
    expect(steadyGlow({ isHeroTurn: false, callAmount: 0 })).toBe('none');
    expect(steadyGlow({ isHeroTurn: false, callAmount: 40 })).toBe('none');
  });
  it('none in WORK mode, even on the hero\'s turn', () => {
    expect(steadyGlow({ isHeroTurn: true, callAmount: 0, workMode: true })).toBe('none');
    expect(steadyGlow({ isHeroTurn: true, callAmount: 40, workMode: true })).toBe('none');
  });
  it('uses the Kyoto action colours with calm peaks', () => {
    expect(EDGE_GLOW.blue.rgb).toBe('78, 163, 222');
    expect(EDGE_GLOW.orange.rgb).toBe('230, 126, 43');
    expect(EDGE_GLOW.red.rgb).toBe('217, 68, 60');
    // Pulled back: the edge only tints the room, the seat and the buttons carry the turn.
    expect(EDGE_GLOW.blue.steadyPeak).toBeLessThanOrEqual(0.14);
    expect(EDGE_GLOW.orange.steadyPeak).toBeLessThanOrEqual(0.14);
    expect(EDGE_GLOW.blue.pulsePeak).toBeLessThanOrEqual(0.2);
    expect(EDGE_GLOW.orange.pulsePeak).toBeLessThanOrEqual(0.2);
  });
});

describe('layer B: one-shot pulses', () => {
  it('the first snapshot after a join / reload never pulses (historic state only seeds the tracker)', () => {
    const step = stepEdgeGlow(null, oppRaises, HERO, null);
    expect(step.pulse).toBeNull();
    expect(step.tracker.hasRaiseOnCurrentStreet).toBe(true);
    expect(initEdgeGlowTracker(start).hasRaiseOnCurrentStreet).toBe(false);
  });

  it('hero fold -> no edge pulse at all (a normal fold is no alarm; the seat shows it)', () => {
    const heroFolds = table({
      actionSeq: 2, activeSeatIndex: 1,
      seats: [seat(0, { status: 'folded', lastActionLabel: 'Fold' }), seat(1, { currentBet: 10 }), seat(2, { currentBet: 20 })],
    });
    expect(run([start, heroFolds]).pulses).toEqual([null, null]);
    // The same snapshot again (a tick without a new action) fires nothing.
    expect(run([start, heroFolds, { ...heroFolds }]).pulses).toEqual([null, null, null]);
  });

  it('an opponent\'s fold -> no pulse', () => {
    const afterHero = heroLimps;
    const oppFolds = table({
      actionSeq: 3, activeSeatIndex: 2, potTotal: 50,
      seats: [seat(0, { stack: 980, currentBet: 20, lastActionLabel: 'Call 20' }), seat(1, { currentBet: 10, status: 'folded', lastActionLabel: 'Fold' }), seat(2, { currentBet: 20, lastActionLabel: 'BB 20' })],
    });
    expect(run([start, afterHero, oppFolds]).pulses).toEqual([null, null, null]);
  });

  it('a preflop limp (call of the big blind without a raise) -> no blue pulse', () => {
    const r = run([start, heroLimps]);
    expect(r.pulses).toEqual([null, null]);
    expect(r.tracker.hasRaiseOnCurrentStreet).toBe(false);
  });

  it('an opponent raises -> one orange pulse and the street is marked as raised', () => {
    const r = run([start, heroLimps, oppRaises]);
    expect(r.pulses).toEqual([null, null, 'orange']);
    expect(r.tracker.hasRaiseOnCurrentStreet).toBe(true);
  });

  it('a call after a raise on the same street -> one blue pulse (opponent or hero)', () => {
    expect(run([start, heroLimps, oppRaises, bbCallsRaise]).pulses).toEqual([null, null, 'orange', 'blue']);
    // The hero's own call of the raise closes the round: it arrives together with the flop.
    const flopAfterHeroCall = table({
      actionSeq: 5, street: 'flop', board: ['2C', '7D', '9H'], activeSeatIndex: 1, potTotal: 180, currentHighBet: 0, minRaiseTo: 20,
      seats: [seat(0, { stack: 940 }), seat(1, { stack: 950 }), seat(2, { stack: 960 })],
    });
    const r = run([start, heroLimps, oppRaises, bbCallsRaise, flopAfterHeroCall]);
    expect(r.pulses[4]).toBe('blue');
    expect(r.tracker.hasRaiseOnCurrentStreet).toBe(false);
  });

  it('the hero\'s own raise fires no orange pulse but marks the street, so the next call pulses blue', () => {
    const heroRaises = table({
      actionSeq: 2, activeSeatIndex: 1, potTotal: 90, currentHighBet: 60, minRaiseTo: 100,
      seats: [seat(0, { stack: 940, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(1, { currentBet: 10 }), seat(2, { currentBet: 20 })],
    });
    const sbCalls = table({
      actionSeq: 3, activeSeatIndex: 2, potTotal: 140, currentHighBet: 60, minRaiseTo: 100,
      seats: [seat(0, { stack: 940, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(1, { stack: 950, currentBet: 60, lastActionLabel: 'Call 50' }), seat(2, { currentBet: 20 })],
    });
    expect(run([start, heroRaises, sbCalls]).pulses).toEqual([null, null, 'blue']);
  });

  it('an all-in above the current street bet counts as a raise; an all-in for less after a raise as a call', () => {
    const shove = table({
      actionSeq: 3, activeSeatIndex: 2, potTotal: 1040, currentHighBet: 1000,
      seats: [seat(0, { stack: 980, currentBet: 20, lastActionLabel: 'Call 20' }), seat(1, { stack: 0, currentBet: 1000, status: 'allin', lastActionLabel: 'All-In 1000' }), seat(2, { currentBet: 20 })],
    });
    expect(run([start, heroLimps, shove]).pulses).toEqual([null, null, 'orange']);
    const shortBefore = table({
      actionSeq: 3, activeSeatIndex: 2, potTotal: 100, currentHighBet: 60,
      seats: [seat(0, { stack: 980, currentBet: 20 }), seat(1, { stack: 950, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(2, { stack: 30, currentBet: 20 })],
    });
    const shortShove = table({
      actionSeq: 4, activeSeatIndex: 0, potTotal: 130, currentHighBet: 60,
      seats: [seat(0, { stack: 980, currentBet: 20 }), seat(1, { stack: 950, currentBet: 60, lastActionLabel: 'Raise 60' }), seat(2, { stack: 0, currentBet: 50, status: 'allin', lastActionLabel: 'All-In 50' })],
    });
    const seeded = stepEdgeGlow(null, shortBefore, HERO, null);
    expect(stepEdgeGlow(shortBefore, shortShove, HERO, seeded.tracker).pulse).toBe('blue');
  });

  it('a street change clears hasRaiseOnCurrentStreet: a check-through flop and a later plain call stay dark', () => {
    const flop = table({
      actionSeq: 5, street: 'flop', board: ['2C', '7D', '9H'], activeSeatIndex: 1, potTotal: 180, currentHighBet: 0, minRaiseTo: 20,
      seats: [seat(0, { stack: 940 }), seat(1, { stack: 950 }), seat(2, { stack: 960 })],
    });
    const sbChecks = table({
      ...flop, actionSeq: 6, activeSeatIndex: 2,
      seats: [seat(0, { stack: 940 }), seat(1, { stack: 950, lastActionLabel: 'Check' }), seat(2, { stack: 960 })],
    });
    const r = run([start, heroLimps, oppRaises, bbCallsRaise, flop, sbChecks]);
    expect(r.pulses.slice(4)).toEqual(['blue', null]);
    expect(r.tracker).toMatchObject({ street: 'flop', hasRaiseOnCurrentStreet: false });
  });

  it('a new hand resets the tracker and asks the layer to drop running pulses', () => {
    const before = run([start, heroLimps, oppRaises]);
    const nextHand = table({ handId: 'h2', actionSeq: 1 });
    const step = stepEdgeGlow(oppRaises, nextHand, HERO, before.tracker);
    expect(step.reset).toBe(true);
    expect(step.pulse).toBeNull();
    expect(step.tracker).toMatchObject({ handId: 'h2', hasRaiseOnCurrentStreet: false });
  });

  it('a spectator (no hero seat) still sees raises and calls, never a red pulse', () => {
    const heroFolds = table({
      actionSeq: 2, activeSeatIndex: 1,
      seats: [seat(0, { status: 'folded', lastActionLabel: 'Fold' }), seat(1, { currentBet: 10 }), seat(2, { currentBet: 20 })],
    });
    expect(run([start, heroFolds], null).pulses).toEqual([null, null]);
    expect(run([start, heroLimps, oppRaises], null).pulses).toEqual([null, null, 'orange']);
  });
});

describe('smooth pulses (no jerky flash on phones)', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles/kyoto-edge-glow.css'), 'utf8');

  it('every pulse swells for at least 220ms and exhales for at least 600ms', () => {
    for (const c of ['red', 'orange', 'blue'] as const) {
      expect(EDGE_GLOW[c].riseMs).toBeGreaterThanOrEqual(220);
      expect(EDGE_GLOW[c].totalMs - EDGE_GLOW[c].riseMs).toBeGreaterThanOrEqual(600);
    }
  });

  it('the CSS peak keyframe matches the configured rise share', () => {
    const block = css.slice(css.indexOf('@keyframes kyoto-edge-pulse {'));
    expect(block).toContain(`${Math.round(PULSE_RISE_SHARE * 100)}% { opacity: 1;`);
    for (const c of ['red', 'orange', 'blue'] as const) {
      expect(Math.abs(EDGE_GLOW[c].riseMs / EDGE_GLOW[c].totalMs - PULSE_RISE_SHARE)).toBeLessThan(0.01);
    }
  });

  it('the steady light never switches hard: no transition: none, and a red cut still fades', () => {
    expect(css).not.toMatch(/transition:\s*none/);
    expect(STEADY_CUT_MS).toBeGreaterThanOrEqual(120);
    expect(STEADY_FADE_IN_MS).toBeGreaterThanOrEqual(STEADY_FADE_MS);
  });

  it('the steady light does not loop: no endless breathing animation on the edge', () => {
    expect(css).not.toMatch(/kyoto-edge-breath/);
    expect(css).not.toMatch(/infinite/);
  });

  it('a quick series of pulses overlays instead of restarting one layer', () => {
    let live: LivePulse[] = [];
    live = pushPulse(live, { pulseKey: 1, color: 'orange' });
    live = pushPulse(live, { pulseKey: 2, color: 'blue' });
    expect(live.map((p) => p.pulseKey)).toEqual([1, 2]);
    live = pushPulse(live, { pulseKey: 3, color: 'orange' });
    live = pushPulse(live, { pulseKey: 4, color: 'red' });
    expect(live.map((p) => p.pulseKey)).toEqual([2, 3, 4]);
    expect(live.length).toBeLessThanOrEqual(MAX_LIVE_PULSES);
    live = dropPulse(live, 3);
    expect(live.map((p) => p.pulseKey)).toEqual([2, 4]);
    expect(dropPulse(live, 99)).toBe(live);
  });
});
