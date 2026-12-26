/** Simulated friends somebody brings along to a table: they sit there like people, and nothing on the wire says otherwise. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RegularLeases } from '../party/matchmaking/regularLeases';
import { PokerTable } from '../party/pokerTable';
import { ROSTER } from '../party/botNames';
import { randomFrom } from '../shared/utils/seededRandom';
import type { ServerSeatState } from '../shared/engine/pokerEngine';
import type { PublicTableState, ServerMessage } from '../shared/types/protocol';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const MINUTE = 60_000;
const PRIVATE = { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6', creator: 'c'.repeat(32) };

function room(o: { code?: string; params?: Record<string, string>; seed?: number } = {}) {
  const code = o.code ?? 'CLUB-PRVT2';
  const leases = new RegularLeases(ROSTER);
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({
    roomCode: code, botRng: randomFrom(o.seed ?? 3),
    timings: { botThinkMs: 5, autoStartDelayMs: 20, showWindowMs: 20, showdownHoldMs: 20, runoutStepMs: 5 },
    transport: { send(id, msg) { inbox.set(id, [...(inbox.get(id) ?? []), JSON.parse(JSON.stringify(msg))]); } },
  });
  table.attachRegulars({
    // Nobody else at the table is called like the friend who is on the way.
    lease: async (count, exclude) => leases.lease(code, count, [...exclude, 'mina'], Date.now(), Math.random),
    renew: async (names) => leases.renew(code, names, Date.now()),
    release: (names) => leases.release(code, names),
  });
  const of = <T extends ServerMessage['type']>(c: string, t: T) => (inbox.get(c) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === t);
  const h = {
    table, leases, inbox, of,
    state: (c = 'ana'): PublicTableState => of(c, 'state:sync').at(-1)!.state,
    names: () => h.state().seats.flatMap((s) => (s ? [s.name] : [])),
    send: (c: string, m: object) => table.handleRaw(c, JSON.stringify(m)),
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    async open() {
      await table.prepareRegulars();
      await table.connect('ana', o.params ?? PRIVATE);
      return h;
    },
    sit: (c = 'ana', seatIndex = 0) => h.send(c, { type: 'seat:join', seatIndex, name: c }),
  };
  return h;
}

describe('friends at a private table', () => {
  it('come once somebody sits, one after the other, and look like everybody else', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina', 'mondfuchs_12']);
    await h.wait(MINUTE);
    expect(h.names()).toEqual([]);
    await h.sit();
    expect(h.names()).toEqual(['ana']);
    const seen = [];
    for (let s = 0; s < 24; s++) { seen.push(h.names().length); await h.wait(1000); }
    expect([...new Set(seen)]).toEqual([1, 2, 3]);
    expect(h.names().sort()).toEqual(['Mina', 'ana', 'mondfuchs_12']);
    await h.send('ana', { type: 'admin:startHand' });
    await h.wait(20_000);
    expect(h.state().handId).not.toBe('');
    // Nothing the browser gets tells them from a person: no flag at the chair, in the ledger or in the id.
    const wire = JSON.stringify(h.inbox.get('ana'));
    expect(wire).not.toMatch(/isBot|isSimulated|companion|persona|"bot-/);
    const mina = h.state().seats.find((s) => s?.name === 'Mina')!;
    const ana = h.state().seats.find((s) => s?.name === 'ana')!;
    expect(mina.playerId).toMatch(/^[0-9a-f-]{36}$/);
    expect(mina.isConnected).toBe(true);
    const plain = (s: object) => Object.keys(s).filter((k) => !['frame', 'deck', 'throw', 'badge', 'title', 'chips', 'win', 'lastActionLabel', 'shownCardIndices', 'revealSeq'].includes(k)).sort();
    expect(plain(mina)).toEqual(plain(ana));
    h.table.dispose();
  });

  it('keep their chair: nobody takes it over and their name is not free', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina']);
    await h.sit();
    await h.wait(12_000);
    await h.table.connect('ben');
    const { seatIndex } = h.state().seats.find((s) => s?.name === 'Mina')!;
    await h.send('ben', { type: 'seat:join', seatIndex, name: 'ben' });
    await h.send('ben', { type: 'seat:join', seatIndex: (seatIndex + 1) % 6 || 1, name: 'mina' });
    expect(h.of('ben', 'error').map((m) => m.code)).toEqual(['SEAT_TAKEN', 'NAME_TAKEN']);
    expect(h.names()).toContain('Mina');
    expect(h.leases.holder('Mina', Date.now())).toBe('CLUB-PRVT2');
    h.table.dispose();
  });

  it('hold their name while they sit and give it back when the people have gone', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina']);
    await h.sit();
    await h.wait(40 * MINUTE);
    expect(h.leases.holder('Mina', Date.now())).toBe('CLUB-PRVT2');
    await h.send('ana', { type: 'seat:leave' });
    await h.wait(MINUTE);
    expect(h.names()).toEqual(['Mina']);
    await h.sit();
    await h.wait(5 * MINUTE);
    expect(h.names()).toContain('Mina');
    await h.send('ana', { type: 'seat:leave' });
    await h.wait(2 * MINUTE);
    expect(h.names()).toEqual([]);
    expect(h.leases.holder('Mina', Date.now())).toBeNull();
    h.table.dispose();
  });

  it('ask the host for chips and leave after a no', async () => {
    for (const yes of [true, false]) {
      const h = await room({ seed: 11 }).open();
      await h.table.bringAlong(['Mina']);
      await h.sit();
      await h.wait(12_000);
      const [mina, ana] = ['Mina', 'ana'].map((n) => h.table.debugServerState().seats.find((s) => s?.name === n)!) as [ServerSeatState, ServerSeatState];
      await h.send('ana', { type: 'admin:startHand' });
      for (let i = 0; i < 4000 && !h.state().pendingRebuys.length; i++) {
        const st = h.state();
        // One big blind left: the next lost hand is the last one.
        if (st.street === 'preflop' && mina.stack > 10) mina.stack = 10;
        if (st.activeSeatIndex === ana.seatIndex) await h.send('ana', { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: st.currentHighBet > st.seats[ana.seatIndex]!.currentBet ? 'call' : 'check' });
        await h.wait(20);
      }
      expect(h.state().pendingRebuys).toEqual([{ playerId: mina.playerId, name: 'Mina', amount: 1000 }]);
      await h.send('ana', { type: 'admin:approveRebuy', playerId: mina.playerId, approved: yes });
      await h.wait(3 * MINUTE);
      expect(h.names().includes('Mina')).toBe(yes);
      h.table.dispose();
    }
  });

  it('go on to the next table, and those who have not come yet stay away', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina']);
    await h.sit();
    await h.wait(12_000);
    await h.table.bringAlong(['Kenji']);
    await h.table.sendAway(['Mina', 'Kenji']);
    await h.wait(MINUTE);
    expect(h.names()).toEqual(['ana']);
    h.table.dispose();
  });

  it('give up on a party that never sits down', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina']);
    await h.wait(11 * MINUTE);
    await h.sit();
    await h.wait(MINUTE);
    expect(h.names()).toEqual(['ana']);
    h.table.dispose();
  });
});

describe('friends at a public table', () => {
  it('get a chair even when others are quicker, and are the last to give it up', async () => {
    // Whoever comes in meets another moment of a hand every time.
    for (let seed = 1; seed <= 12; seed++) {
      const h = await room({ code: 'CASUAL-ABCDEFGH', params: {}, seed }).open();
      await h.wait(MINUTE + seed * 700);
      await h.table.bringAlong(['Mina']);
      await h.sit();
      for (let s = 0; s < 60 && !h.names().includes('Mina'); s++) await h.wait(1000);
      expect(h.names()).toContain('Mina');
      for (const c of ['ben', 'cem', 'dia', 'eva']) { await h.table.connect(c); await h.sit(c); await h.wait(seed * 7); }
      const people = ['ana', 'ben', 'cem', 'dia', 'eva'];
      // A chair is promised for after the hand, and a hand in which nobody answers takes its time.
      for (let t = 0; t < 300 && !people.every((n) => h.names().includes(n)); t++) await h.wait(1000);
      expect(h.names().filter((n) => people.includes(n)).sort()).toEqual(people);
      expect(h.names()).toContain('Mina');
      expect(JSON.stringify(h.inbox.get('ana'))).not.toMatch(/companion|persona/);
      h.table.dispose();
    }
  });

  it('stay after a big win and buy in again when their chips are gone', async () => {
    const h = await room({ code: 'CASUAL-ABCDEFGH', params: {} }).open();
    await h.table.bringAlong(['Mina']);
    await h.sit();
    for (let s = 0; s < 60 && !h.names().includes('Mina'); s++) await h.wait(1000);
    const inside = h.table['table'];
    const mina = [...inside.players.values()].find((m) => m.name === 'Mina')!;
    // How long she stays is drawn by chance; here only chips could send her home.
    mina.profile!.handLimit = Infinity;
    // One hand after the other with 400 big blinds, then with half of one: sooner or later the last chip is gone.
    for (const chips of [4000, 4000, ...Array<number>(12).fill(5)]) {
      for (let ms = 0; ms < 60_000 && inside.hand; ms += 5) await h.wait(5);
      inside.seatOf(mina)!.stack = chips;
      const next = inside.handCounter + 1;
      for (let ms = 0; ms < 60_000 && (inside.handCounter < next || inside.hand); ms += 5) await h.wait(5);
      expect(h.names()).toContain('Mina');
    }
    expect(mina.rebuyCount).toBeGreaterThan(0);
    h.table.dispose();
  });
});

describe('who sits there, for the player window', () => {
  it('tells the server apart what the browser cannot', async () => {
    const h = await room().open();
    await h.table.bringAlong(['Mina']);
    await h.sit();
    await h.wait(12_000);
    const id = (name: string) => h.state().seats.find((s) => s?.name === name)!.playerId;
    expect(h.table.whoIs(id('ana'))).toEqual({ kind: 'guest', name: 'ana', here: { hands: 0, won: 0 } });
    expect(h.table.whoIs(id('Mina'))).toMatchObject({ kind: 'simulated', name: 'Mina', rpFloor: null });
    expect(h.table.whoIs('nobody')).toBeNull();
    await h.send('ana', { type: 'host:setFillBots', enabled: true });
    const bot = h.state().seats.find((s) => s?.isBot)!;
    expect(h.table.whoIs(bot.playerId)).toMatchObject({ kind: 'simulated', name: bot.name });
    expect(h.names()).toContain('Mina');
    await h.send('ana', { type: 'host:setFillBots', enabled: false });
    expect(h.names().sort()).toEqual(['Mina', 'ana']);
    h.table.dispose();
  });
});

describe('a regular somebody comes to watch', () => {
  it('sits at the table from the first look on, and there is a chair for the friend', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const h = room({ code: 'CASUAL-ABCDEFGH', params: {}, seed });
      h.leases.renew('CASUAL-ABCDEFGH', ['Mina'], Date.now());
      h.table.expectRegular('Mina');
      expect(h.table.hosts('mina')).toBe(true);
      await h.open();
      expect(h.names()).toContain('Mina');
      expect(h.names().filter((n) => n === 'Mina')).toHaveLength(1);
      await h.sit();
      for (let s = 0; s < 120 && !h.names().includes('ana'); s++) await h.wait(1000);
      expect(h.names()).toEqual(expect.arrayContaining(['ana', 'Mina']));
      expect(JSON.stringify(h.inbox.get('ana'))).not.toMatch(/companion|persona/);
      h.table.dispose();
    }
  });

  it('is given up while the name is only kept in reserve', async () => {
    const h = await room({ code: 'CASUAL-ABCDEFGH', params: {} }).open();
    await h.wait(1000);
    const [reserve] = h.table['table'].names.pooled();
    expect(reserve).toBeTruthy();
    expect(h.table.hosts(reserve)).toBe(false);
    expect(h.table['table'].names.pooled()).not.toContain(reserve);
    expect(h.table.hosts(h.names()[0])).toBe(true);
    h.table.dispose();
  });

  it('goes back when nobody comes', async () => {
    const h = room({ code: 'CASUAL-ABCDEFGH', params: {} });
    h.leases.renew('CASUAL-ABCDEFGH', ['Mina'], Date.now());
    h.table.expectRegular('Mina');
    await h.wait(13 * MINUTE);
    expect(h.leases.holder('Mina', Date.now())).toBeNull();
    h.table.dispose();
  });
});
