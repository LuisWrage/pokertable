import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { SeasonBook } from '../party/table/options';
import { randomFrom } from '../shared/utils/seededRandom';
import type { PublicTableState, ServerMessage } from '../shared/types/protocol';
import { isListableCode, isPublicTable } from '../shared/utils/tableCodes';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const CODE = 'INTRO-A1B2C3D4';

function room(roomCode = CODE, seed = 3, seasonBook?: SeasonBook) {
  const states = new Map<string, PublicTableState>();
  const auth = new Map<string, { playerId: string; seatToken: string }>();
  const table = new PokerTable({
    roomCode,
    ...(seasonBook ? { seasonBook } : {}),
    botRng: randomFrom(seed),
    timings: { botThinkMs: 40, botArrivalMs: 500, autoStartDelayMs: 50, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 30 },
    transport: {
      send(id: string, msg: ServerMessage) {
        if (msg.type === 'state:sync') states.set(id, structuredClone(msg.state));
        if (msg.type === 'session:auth') auth.set(id, msg);
      },
    },
  });
  const state = (id = 'new') => states.get(id)!;
  const seatOf = (id = 'new') => state(id).seats.find((s) => s?.playerId === auth.get(id)?.playerId) ?? null;
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 2000 && !done(); i++) await vi.advanceTimersByTimeAsync(20);
    expect(done()).toBe(true);
  };
  return {
    table, state, seatOf, until, auth: (id = 'new') => auth.get(id)!,
    sit: (id = 'new', name = 'Neu') => table.handleRaw(id, JSON.stringify({ type: 'seat:join', seatIndex: 0, name })),
    myTurn: (id = 'new') => state(id).activeSeatIndex !== null && state(id).activeSeatIndex === seatOf(id)?.seatIndex,
  };
}

it('waits with the others for the newcomer, whose first hand is the first hand of the table', async () => {
  const h = room();
  await h.table.connect('new');
  expect(h.state().seats.filter(Boolean)).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(400);
  expect(h.state().handId).toBe('');
  await h.sit();
  await h.until(() => h.state().handId !== '');
  expect(h.seatOf()).toMatchObject({ hasCards: true });
  expect(h.state().config).toMatchObject({ maxSeats: 6, smallBlind: 5, bigBlind: 10, startingStack: 1000 });
  h.table.dispose();
});

it('looks like every public round: no host, nobody marked as a bot, and it is on no list', async () => {
  const h = room();
  await h.table.connect('new');
  await h.sit();
  expect(isPublicTable(h.state())).toBe(true);
  expect(isListableCode(CODE)).toBe(false);
  expect(h.state().seats.some((s) => s?.isBot || s?.isHost)).toBe(false);
  h.table.dispose();
});

it('gives the newcomer no clock, the others have theirs', async () => {
  const h = room();
  await h.table.connect('new');
  await h.sit();
  const others: boolean[] = [];
  await h.until(() => {
    if (h.state().activeSeatIndex !== null && !h.myTurn()) others.push(h.state().turnDeadlineTs !== null);
    return h.myTurn();
  });
  expect(others.every(Boolean)).toBe(true);
  expect(h.state().turnDeadlineTs).toBeNull();
  const { handId, actionSeq } = h.state();
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(h.state()).toMatchObject({ handId, actionSeq });
  await h.table.handleRaw('new', JSON.stringify({ type: 'game:action', handId, actionSeq, action: 'fold' }));
  expect(h.seatOf()?.status).toBe('folded');
  h.table.dispose();
});

it('starts the clock when the newcomer is gone and stops it when they are back', async () => {
  const h = room();
  await h.table.connect('watch');
  await h.table.connect('new');
  await h.sit();
  await h.until(() => h.myTurn());
  await h.table.disconnect('new');
  expect(h.state('watch').turnDeadlineTs).not.toBeNull();
  const { playerId, seatToken } = h.auth();
  await h.table.connect('back', { pid: playerId, token: seatToken });
  expect(h.state('back').turnDeadlineTs).toBeNull();
  await h.table.disconnect('back');
  const { handId, actionSeq } = h.state('watch');
  await vi.advanceTimersByTimeAsync(26_000);
  expect([handId, actionSeq]).not.toEqual([h.state('watch').handId, h.state('watch').actionSeq]);
  h.table.dispose();
});

it('with a second person at the table both have a clock, so nobody can hold up the other', async () => {
  const h = room();
  await h.table.connect('new');
  await h.table.connect('two');
  await h.sit();
  await h.sit('two', 'Zwei');
  await h.until(() => h.seatOf('two') !== null && h.myTurn());
  expect(h.state().turnDeadlineTs).not.toBeNull();
  h.table.dispose();
});

it('the ordinary public round keeps its clock for everybody', async () => {
  const h = room('CASUAL-A1B2C3D4');
  await h.table.connect('new');
  await h.sit();
  await h.until(() => h.myTurn());
  expect(h.state().turnDeadlineTs).not.toBeNull();
  h.table.dispose();
});

it('counts nothing for the challenges of an account', async () => {
  const count = vi.fn<SeasonBook['count']>(async () => ({ rp: 0, steps: [] }));
  const h = room(CODE, 3, { standing: async () => ({ rp: 0, leaves: [], keepsakes: [] }), count, meet: async () => undefined, settle: async () => undefined });
  await h.table.connect('new', {}, { id: 'acc_new', rp: 0, leaves: [], keepsakes: [] });
  await h.sit();
  const seen = new Set<string>();
  await h.until(() => {
    seen.add(h.state().handId);
    const st = h.state();
    if (h.myTurn()) void h.table.handleRaw('new', JSON.stringify({ type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: (h.seatOf()?.currentBet ?? 0) >= st.currentHighBet ? 'check' : 'call' }));
    return seen.size > 5;
  });
  await h.table.handleRaw('new', JSON.stringify({ type: 'seat:leave' }));
  await vi.advanceTimersByTimeAsync(2000);
  expect(count).not.toHaveBeenCalled();
  h.table.dispose();
});
