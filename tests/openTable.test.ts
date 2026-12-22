import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CasualPool } from '../party/matchmaking/casualPool';
import { PokerTable } from '../party/pokerTable';
import { arrivalDelayMs, drawCrowd, drawStayHands, guestLeaves } from '../party/publicCrowd';
import { createSeededRng } from '../src/engine/botBrain';
import { createShuffledDeck } from '../src/engine/pokerEngine';
import { smartExtractRoomCode } from '../src/utils/recentRooms';
import { parseRoute } from '../src/hooks/useRoute';
import type { CasualReport } from '../party/matchmaking/casualPool';
import type { PublicTableState, ServerMessage } from '../src/types/protocol';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const KEY = 'K7P2QX';
const PUBLIC = { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6', vis: 'public', inv: KEY };

function room(seed: number, timings: object = { botArrivalMs: 100 }) {
  const inbox = new Map<string, ServerMessage[]>();
  const rand = createSeededRng(seed + 900);
  const table = new PokerTable({
    roomCode: 'CLUB-TEST1',
    deckFactory: () => {
      const d = createShuffledDeck().sort();
      for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
      return d;
    },
    botRng: createSeededRng(seed),
    timings: { botThinkMs: 20, autoStartDelayMs: 60, showWindowMs: 100, showdownHoldMs: 100, runoutStepMs: 20, ...timings },
    transport: { send(id, msg) { const l = inbox.get(id) ?? []; l.push(JSON.parse(JSON.stringify(msg))); inbox.set(id, l); } },
  });
  const of = <T extends ServerMessage['type']>(c: string, t: T) =>
    (inbox.get(c) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === t);
  const h = {
    table, inbox,
    state: (c: string): PublicTableState => of(c, 'state:sync').at(-1)!.state,
    auth: (c: string): { playerId: string; seatToken: string } => of(c, 'session:auth').at(-1)!,
    errors: (c: string): string[] => of(c, 'error').map((m) => m.code),
    send: (c: string, m: object) => table.handleRaw(c, JSON.stringify(m)),
    sit: (c: string, name: string, seatIndex = 0) => h.send(c, { type: 'seat:join', seatIndex, name }),
    names: () => h.state('host').seats.map((s) => s?.name ?? null),
    count: () => h.state('host').seats.filter(Boolean).length,
    /** Plays everyone with a socket passively (check, else fold) until `done` or the time is up. */
    async until(done: () => boolean, conns: string[], steps = 3000): Promise<boolean> {
      for (let i = 0; i < steps; i++) {
        if (done()) return true;
        for (const c of conns) {
          const st = h.state(c);
          const me = st.seats.find((s) => s && s.playerId === h.auth(c)?.playerId);
          if (me && st.activeSeatIndex === me.seatIndex) {
            await h.send(c, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: me.currentBet >= st.currentHighBet ? 'check' : 'fold' });
          }
        }
        await vi.advanceTimersByTimeAsync(50);
      }
      return done();
    },
  };
  return h;
}

/** Six people at a full table: the host, and five from the public list. */
async function fullOfPeople(seed: number) {
  const h = room(seed, { botArrivalMs: 10_000_000 });
  await h.table.connect('host', PUBLIC);
  await h.sit('host', 'Host');
  const strangers = ['s1', 's2', 's3', 's4', 's5'];
  for (const [i, c] of strangers.entries()) {
    await h.table.connect(c);
    await h.sit(c, `Fremd${i + 1}`, i + 1);
  }
  expect(await h.until(() => h.count() === 6 && h.state('host').street === 'waiting', ['host', ...strangers])).toBe(true);
  return { h, strangers };
}

describe('private table', () => {
  it('never seats anybody on its own and is not reported to the public list', async () => {
    const h = room(1);
    const reports: unknown[] = [];
    h.table.onCasualReport = (r) => reports.push(r);
    await h.table.connect('host', { ...PUBLIC, vis: 'private' });
    await h.sit('host', 'Host');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.count()).toBe(1);
    expect(reports).toEqual([]);
    h.table.dispose();
  });
});

describe('public table', () => {
  it('starts empty, fills one after the other once the host sits, and marks nobody', async () => {
    const h = room(3);
    const reports: CasualReport[] = [];
    h.table.onCasualReport = (r) => reports.push(r);
    await h.table.connect('host', PUBLIC);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.count()).toBe(0);
    await h.sit('host', 'Host', 2);
    expect(h.names()[2]).toBe('Host');
    const seen = new Set<number>();
    await h.until(() => { seen.add(h.count()); return h.count() >= 3; }, ['host']);
    expect([...seen].slice(0, 3)).toEqual([1, 2, 3]);
    expect(h.state('host').seats[2]!.isHost).toBe(true);
    const wire = JSON.stringify(h.inbox.get('host'));
    expect(wire).not.toMatch(/isBot|isExplicitBot|isSimulatedOpponent|"bot-/);
    expect(wire).not.toContain(KEY);
    expect(reports.at(-1)).toMatchObject({ watching: 1, occupied: 1, seats: 6, closed: false });
    h.table.dispose();
  });

  it('a guest without the key never gets a chair from a person, an invited one does, after the hand', async () => {
    const { h, strangers } = await fullOfPeople(5);
    await h.table.connect('late', { inv: 'WRONG1' });
    await h.sit('late', 'Spaet');
    expect(h.errors('late')).toContain('TABLE_FULL');

    await h.until(() => h.state('host').street === 'preflop', ['host', ...strangers]);
    await h.table.connect('friend', { inv: KEY });
    await h.sit('friend', 'Freund');
    expect(h.errors('friend')).toContain('SEAT_RESERVED');
    expect(h.names()).not.toContain('Freund');
    const warned = strangers.filter((c) => h.errors(c).includes('SEAT_YIELDING'));
    expect(warned).toHaveLength(1);
    expect(await h.until(() => h.names().includes('Freund'), ['host', ...strangers])).toBe(true);
    const out = strangers.filter((c) => h.errors(c).includes('SEAT_YIELDED'));
    expect(out).toEqual(warned);
    expect(h.names()).toContain('Host');
    expect(h.count()).toBe(6);
    h.table.dispose();
  });

  it('invited guests keep their chair: a second one takes a stranger again, never the host or the first', async () => {
    const { h, strangers } = await fullOfPeople(8);
    const friends = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
    for (const f of friends) {
      await h.table.connect(f, { inv: KEY });
      await h.sit(f, `Freund-${f}`);
      await h.until(() => h.names().includes(`Freund-${f}`) || h.errors(f).includes('TABLE_FULL'), ['host', ...strangers, ...friends.filter((x) => h.inbox.has(x))]);
    }
    expect(h.names().filter((n) => n?.startsWith('Freund-'))).toHaveLength(5);
    expect(h.names()).toContain('Host');
    expect(h.errors('f6')).toContain('TABLE_FULL');
    h.table.dispose();
  });

  it('a filled-up table makes room for a person from the public list without telling whose chair it is', async () => {
    const h = room(11);
    await h.table.connect('host', { ...PUBLIC, seats: '2' });
    await h.sit('host', 'Host');
    await h.until(() => h.count() === 2, ['host']);
    await h.table.connect('s1');
    await h.sit('s1', 'Fremd');
    expect(await h.until(() => h.names().includes('Fremd'), ['host', 's1'].slice(0, 1))).toBe(true);
    h.table.dispose();
  });

  it('a stranger never becomes host, the host gets the role back', async () => {
    const h = room(13, { botArrivalMs: 10_000_000 });
    await h.table.connect('host', PUBLIC);
    await h.table.connect('s1');
    await h.sit('s1', 'Fremd', 1);
    expect(h.state('host').seats.some((s) => s?.isHost)).toBe(false);
    await h.sit('host', 'Host', 0);
    expect(h.state('host').seats[0]!.isHost).toBe(true);
    await h.send('host', { type: 'seat:leave' });
    await h.until(() => !h.names().includes('Host'), ['s1']);
    expect(h.state('host').seats.some((s) => s?.isHost)).toBe(false);
    await h.sit('host', 'Host', 0);
    await h.until(() => h.names().includes('Host'), ['s1']);
    expect(h.state('host').seats[0]!.isHost).toBe(true);
    h.table.dispose();
  });

  it('host kick and forced sit-out work on every guest', async () => {
    const h = room(17);
    await h.table.connect('host', PUBLIC);
    await h.sit('host', 'Host');
    await h.until(() => h.count() >= 3, ['host']);
    const [a, b] = h.state('host').seats.filter((s) => s && s.name !== 'Host').map((s) => s!.playerId);
    const there = (id: string) => h.state('host').seats.some((s) => s?.playerId === id);
    await h.send('host', { type: 'admin:kick', playerId: a });
    expect(there(a!)).toBe(false);
    await h.send('host', { type: 'admin:forceSitOut', playerId: b });
    expect(await h.until(() => !there(b!), ['host'])).toBe(true);
    h.table.dispose();
  });

  it('pausing stops arrivals and takes the table off the public list', async () => {
    const h = room(19);
    let last: CasualReport | undefined;
    h.table.onCasualReport = (r) => { last = r; };
    await h.table.connect('host', PUBLIC);
    await h.sit('host', 'Host');
    await h.send('host', { type: 'admin:pause', paused: true });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.count()).toBe(1);
    expect(last?.closed).toBe(true);
    await h.send('host', { type: 'admin:pause', paused: false });
    expect(await h.until(() => h.count() > 1, ['host'])).toBe(true);
    h.table.dispose();
  });
});

describe('directory and codes', () => {
  it('lists a public CLUB table by its own size and drops it when closed', () => {
    const pool = new CasualPool(() => 0, () => 'CASUAL-NEWONE22');
    pool.report('CLUB-AB2CD', { watching: 2, occupied: 2, running: true, seats: 3 });
    expect(pool.pick()).toBe('CLUB-AB2CD');
    pool.report('CLUB-AB2CD', { watching: 3, occupied: 3, running: true, seats: 3 });
    expect(pool.pick()).toBe('CASUAL-NEWONE22');
    pool.report('CLUB-AB2CD', { watching: 2, occupied: 2, running: true, seats: 3, closed: true });
    expect(pool.pick('CASUAL-NEWONE22')).toBeNull();
  });

  it('the invite code carries the key through link, paste and route', () => {
    expect(parseRoute(`/room/CLUB-AB2CD-${KEY}`)).toEqual({ name: 'room', roomCode: 'CLUB-AB2CD', inviteKey: KEY });
    expect(parseRoute('/room/CLUB-AB2CD')).toEqual({ name: 'room', roomCode: 'CLUB-AB2CD' });
    expect(parseRoute('/room/COMP-AIZOME-MP7K2PQX')).toEqual({ name: 'room', roomCode: 'COMP-AIZOME-MP7K2PQX' });
    expect(smartExtractRoomCode(`Komm: https://x.dev/room/club-ab2cd-${KEY}`)).toBe(`CLUB-AB2CD-${KEY}`);
    expect(smartExtractRoomCode(`Code CLUB-AB2CD-${KEY} bis gleich`)).toBe(`CLUB-AB2CD-${KEY}`);
  });
});

describe('how the crowd behaves (model)', () => {
  const EVENING = Date.UTC(2026, 11, 21, 19, 30); // 20:30 in Berlin
  const share = (list: boolean[]) => list.filter(Boolean).length / list.length;

  it('evening tables usually fill to the last chair, a few stay small', () => {
    const rng = createSeededRng(42);
    const targets = Array.from({ length: 4000 }, () => drawCrowd(6, EVENING, 0, rng).target);
    expect(share(targets.map((t) => t === 6))).toBeGreaterThan(0.4);
    expect(share(targets.map((t) => t >= 5))).toBeGreaterThan(0.7);
    expect(share(targets.map((t) => t === 2))).toBeGreaterThan(0.01);
    for (const seats of [2, 3, 4, 9]) {
      for (let i = 0; i < 300; i++) {
        const { target } = drawCrowd(seats, EVENING, 0, rng);
        expect(target).toBeGreaterThanOrEqual(2);
        expect(target).toBeLessThanOrEqual(seats);
      }
    }
  });

  it('the first guest comes within 25 s, a full six-seater takes about one to three minutes', () => {
    const rng = createSeededRng(7);
    const crowd = { level: 'busy' as const, target: 6, redrawAtHand: 60 };
    const times = Array.from({ length: 2000 }, () => {
      let t = 0;
      for (let n = 1; n < 6; n++) {
        const d = arrivalDelayMs(crowd, n, 6, 0, rng);
        if (n === 1) expect(d).toBeLessThanOrEqual(25_000);
        t += d;
      }
      return t / 1000;
    }).sort((a, b) => a - b);
    expect(times[1000]).toBeGreaterThan(60);
    expect(times[1000]).toBeLessThan(180);
  });

  it('guests stay for many hands, leaving early is rare', () => {
    const rng = createSeededRng(9);
    const stays = Array.from({ length: 4000 }, () => drawStayHands(rng)).sort((a, b) => a - b);
    expect(stays[0]).toBeGreaterThanOrEqual(12);
    expect(share(stays.map((s) => s < 30))).toBeLessThan(0.1);
    expect(stays[2000]).toBeGreaterThan(50);
    expect(guestLeaves({ hands: 5, handLimit: 60, stack: 900, startingStack: 1000, rebuys: 0 }, rng)).toBe(false);
    expect(guestLeaves({ hands: 60, handLimit: 60, stack: 900, startingStack: 1000, rebuys: 0 }, rng)).toBe(true);
    expect(guestLeaves({ hands: 5, handLimit: 60, stack: 0, startingStack: 1000, rebuys: 2 }, rng)).toBe(true);
  });
});
