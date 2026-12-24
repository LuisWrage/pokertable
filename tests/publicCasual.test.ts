import { createShuffledDeck } from '../shared/engine/pokerEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CasualPool } from '../party/matchmaking/casualPool';
import { PokerTable } from '../party/pokerTable';
import { createSeededRng } from '../shared/engine/botBrain';
import { type PublicTableState } from '../shared/types/protocol';

const code = 'CASUAL-A1B2C3D4';
function room(seed = 7) {
  const states = new Map<string, PublicTableState>();
  const table = new PokerTable({roomCode: code, deckFactory: () => createShuffledDeck().sort(), botRng: createSeededRng(seed),
    timings: {botThinkMs: 40, botArrivalMs: 500, autoStartDelayMs: 50, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 30},
    transport: {send(id,msg) { if (msg.type === 'state:sync') states.set(id, structuredClone(msg.state)); }},
  });
  return {table, state: (id='watch') => states.get(id)!};
}
beforeEach(() => {vi.useFakeTimers();});
afterEach(() => {vi.useRealTimers();});

it('shares cold starts, prefers running tables, excludes the previous and forgets stale rooms', () => {
  let seq=0, now=0;
  const pool = new CasualPool(() => now, () => 'CASUAL-' + String(++seq).padStart(8,'0'));
  const a = pool.pick()!;
  expect(pool.pick()).toBe(a);
  const b = pool.pick(a)!;
  expect(b).not.toBe(a);
  pool.report(b, {running:true, occupied:3, watching:1});
  expect(pool.pick()).toBe(b);
  pool.report(b, {running:true, occupied:6, watching:7});
  expect(pool.pick()).toBe(a);
  now = 120001;
  expect([a,b]).not.toContain(pool.pick());
});

it('watches a real 6-max hand with no host, joins once with 100 BB on the next deal, refills and sleeps', async () => {
  const { table, state } = room();
  await table.connect('watch', { seats:'9', bots:'0', pw:'x', stack:'2', sb:'1' });
  const first = state();
  expect(first.handId).not.toBe('');
  expect(first.config).toMatchObject({maxSeats:6, startingStack:1000, bigBlind:10});
  expect([2,3]).toContain(first.seats.filter(Boolean).length);
  expect(first.seats.every(s => !s || !s.isHost)).toBe(true);
  expect(JSON.stringify(first)).not.toMatch(/isSimulatedOpponent|isBot|bot-|serverHoleCards|archetype/);
  const join = JSON.stringify({type:'seat:join', seatIndex:0, name:'Luis'});
  await Promise.all([table.handleRaw('watch',join),table.handleRaw('watch',join)]);
  const mine = () => state().seats.filter(s=>s?.name === 'Luis');
  expect(mine()).toHaveLength(1);
  expect(mine()[0]).toMatchObject({status:'sitting_out', stack:1000, hasCards:false, isHost:false});
  for (let i=0; i<200 && first.handId===state().handId; i++) await vi.advanceTimersByTimeAsync(25);
  expect(state().handId).not.toBe(first.handId);
  expect(mine()[0]?.holeCards).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(3000);
  expect(state().seats.filter(Boolean).length).toBeLessThanOrEqual(5);
  await table.disconnect('watch');
  await vi.advanceTimersByTimeAsync(120000);
  expect(table.viewFor(null).street).toBe('waiting');
  expect(table.debugBotTimerPending()).toBe(false);
  table.dispose();
});

it('seats only simulated players nobody can tell apart, and fills up to its target', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { table, state } = room(seed);
    await table.connect('watch');
    const others = state().seats.filter((s) => s !== null);
    expect(others.length).toBeGreaterThan(0);
    for (const s of others) expect(table.whoIs(s.playerId)).toMatchObject({ kind: 'simulated', name: s.name });
    if (seed === 1) {
      await vi.advanceTimersByTimeAsync(3000);
      expect(state().seats.filter(Boolean)).toHaveLength(5);
    }
    table.dispose();
  }
});

it('serializes competing observers, reserves no chair just for watching and never deals late arrivals into this hand', async () => {
  const {table, state} = room(39);
  await table.connect('watch');
  const first = state();
  const free = first.seats.filter(s => !s).length;
  const ids = Array.from({length:free+2}, (_,i) => 'person'+i);
  await Promise.all(ids.map(id => table.connect(id)));
  expect(state().seats.filter(s => !s)).toHaveLength(free);
  await Promise.all(ids.map(id => table.handleRaw(id, JSON.stringify({type:'seat:join',name:id,seatIndex:1}))));
  const occupied = state().seats.filter(s => s?.name.startsWith('person'));
  expect(occupied).toHaveLength(free);
  expect(new Set(occupied.map(s=>s!.playerId)).size).toBe(free);
  expect(occupied.every(s => !s?.hasCards && s?.stack===1000)).toBe(true);
  expect(state().handId).toBe(first.handId);
  table.dispose();
});
