import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';
import { CasualPool } from '../party/matchmaking/casualPool';
import { PokerTable } from '../party/pokerTable';
import { createSeededRng } from '../shared/engine/botBrain';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { SettledHandEvent } from '../party/persistence/event';
import type { PublicTableState, ServerMessage } from '../shared/types/protocol';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function room(roomCode: string, seed: number, storage?: ReturnType<typeof sqliteRoomStorage>) {
  const inbox = new Map<string, ServerMessage[]>();
  const rand = createSeededRng(seed + 900);
  const table = new PokerTable({ roomCode, storage,
    deckFactory: () => {
      const d = createShuffledDeck().sort();
      for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
      return d;
    },
    botRng: createSeededRng(seed),
    timings: { botThinkMs: 20, botArrivalMs: 0, autoStartDelayMs: 60, showWindowMs: 100, showdownHoldMs: 100, runoutStepMs: 20 },
    transport: { send(id, msg) { const l = inbox.get(id) ?? []; l.push(JSON.parse(JSON.stringify(msg))); inbox.set(id, l); } } });
  const of = <T extends ServerMessage['type']>(c: string, t: T) =>
    (inbox.get(c) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === t);
  return {
    table,
    state: (c: string): PublicTableState => of(c, 'state:sync').at(-1)!.state,
    auth: (c: string): { playerId: string; seatToken: string } => of(c, 'session:auth').at(-1)!,
    errors: (c: string): string[] => of(c, 'error').map(m => m.code),
    send: (c: string, m: object) => table.handleRaw(c, JSON.stringify(m)),
  };
}

it('public casual: server seats make room until six people sit, the seventh gets TABLE_FULL', async () => {
  const h = room('CASUAL-T2D00001', 8);
  for (let i = 0; i < 7; i++) await h.table.connect('p' + i);
  for (let i = 0; i < 7; i++) { await h.send('p' + i, { type: 'seat:join', seatIndex: 0, name: 'Gast' + i }); await vi.advanceTimersByTimeAsync(5); }
  for (let i = 0; i < 400 && h.state('p0').seats.filter(s => s?.name.startsWith('Gast')).length < 6; i++) await vi.advanceTimersByTimeAsync(50);
  const people = h.state('p0').seats.filter(s => s?.name.startsWith('Gast'));
  expect(people).toHaveLength(6);
  expect(h.errors('p6')).toContain('TABLE_FULL');
  // The reservation notice must not say which chair was a server seat.
  expect(JSON.stringify([...Array(6).keys()].map(i => h.errors('p' + i)))).not.toMatch(/übernimmst/);
  h.table.dispose();
}, 30000);

it('public casual: the directory counts people only and groups them', () => {
  let n = 0;
  const pool = new CasualPool(() => 0, () => 'CASUAL-' + String(++n).padStart(8, '0'));
  pool.report('CASUAL-AAAAAAAA', { running: true, occupied: 1, watching: 1 });
  pool.report('CASUAL-BBBBBBBB', { running: true, occupied: 3, watching: 3 });
  pool.report('CASUAL-CCCCCCCC', { running: true, occupied: 6, watching: 6 });
  expect(pool.pick()).toBe('CASUAL-BBBBBBBB');
  expect(pool.pick('CASUAL-BBBBBBBB')).toBe('CASUAL-AAAAAAAA');
});

it('public casual: bust, rebuy 100 BB between hands, dealt in again', async () => {
  const h = room('CASUAL-T2D00002', 5);
  await h.table.connect('p');
  await h.send('p', { type: 'seat:join', seatIndex: 0, name: 'Pia' });
  const id = h.auth('p').playerId;
  const mine = () => h.state('p').seats.find(x => x?.playerId === id)!;
  let busted = false;
  for (let t = 0; t < 4000 && !busted; t++) {
    const st = h.state('p'); const me = mine();
    if (me.stack === 0 && !me.hasCards) busted = true;
    else if (st.activeSeatIndex === me.seatIndex) await h.send('p', { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: 'allin' });
    await vi.advanceTimersByTimeAsync(40);
  }
  expect(busted).toBe(true);
  await h.send('p', { type: 'game:requestRebuy', amount: 99999 }); // amount is fixed by the server
  expect(h.errors('p')).toEqual([]);
  expect(mine().stack).toBe(1000);
  let dealt = false;
  for (let t = 0; t < 400 && !dealt; t++) { await vi.advanceTimersByTimeAsync(40); dealt = mine().hasCards; }
  expect(dealt).toBe(true);
  h.table.dispose();
}, 30000);

it('public casual: a reload between hands re-seats with the same stack', async () => {
  const h = room('CASUAL-T2D00003', 6);
  await h.table.connect('p');
  await h.send('p', { type: 'seat:join', seatIndex: 0, name: 'Pia' });
  const { playerId, seatToken } = h.auth('p');
  h.table.debugServerState().seats.find(s => s?.playerId === playerId)!.stack = 1234;
  for (let t = 0; t < 400 && h.state('p').seats.find(x => x?.playerId === playerId)?.hasCards; t++) await vi.advanceTimersByTimeAsync(20);
  await h.table.disconnect('p');
  await h.table.connect('p2', { pid: playerId, token: seatToken });
  await h.send('p2', { type: 'seat:join', seatIndex: 0, name: 'Pia', playerId, seatToken });
  expect(h.state('p2').seats.find(x => x?.name === 'Pia')?.stack).toBe(1234);
  h.table.dispose();
}, 30000);

it('competitive: settlements conserve chips over seeds with an aggressive human, no frozen hand', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  let rows = 0;
  try {
    for (let seed = 1; seed <= 4; seed++) {
      const s = sqliteRoomStorage();
      const h = room('COMP-BASALT-T2D' + seed + 'X', seed, s);
      await h.table.connect('a');
      await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Alba', competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 100 } });
      const rng = createSeededRng(seed * 7);
      for (let t = 0; t < 1200; t++) {
        const st = h.state('a'); const me = st.seats.find(x => x?.playerId === h.auth('a')?.playerId);
        if (me && st.activeSeatIndex === me.seatIndex) {
          const r = rng();
          const action = r < .15 ? 'allin' : r < .35 ? 'raise' : me.currentBet >= st.currentHighBet ? 'check' : r < .7 ? 'call' : 'fold';
          await h.send('a', { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action, amount: action === 'raise' ? st.minRaiseTo : undefined });
        }
        await vi.advanceTimersByTimeAsync(40);
      }
      for (const row of s.sql.exec<{ payload: string }>('SELECT payload FROM settlement_outbox').toArray()) {
        rows++;
        const e = JSON.parse(row.payload) as SettledHandEvent;
        const sum = (k: 'startChips' | 'endChips') => e.results.reduce((n, r) => n + r[k], 0);
        expect(sum('endChips'), e.handId).toBe(sum('startChips'));
      }
      h.table.dispose();
    }
    expect(err.mock.calls.filter(c => String(c[0]).includes('settlement'))).toEqual([]);
    expect(rows).toBeGreaterThan(50);
  } finally { err.mockRestore(); }
}, 60000);
