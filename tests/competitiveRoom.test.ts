import { sqliteRoomStorage } from './support/sqlite';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import { nextDelivery, OUTBOX_LIMIT, type RoomStorageLike } from '../party/persistence/outbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { TableTimings } from '../party/table/options';
import { calculateSessionRpDelta } from '../shared/competitive/competitiveEngine';
import { getTier } from '../shared/competitive/tiers';
import { isBotName } from '../party/botNames';
import { parseClientMessage } from '../party/clientMessages';
import { buildCompetitiveRoomConfig, parseCompetitiveRoomCode } from '../party/roomConfig';
import { createSeededRng } from '../shared/engine/botBrain';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type {
  ClientMessage,
  CompetitiveJoinInfo,
  CompetitiveSessionSettlement,
  PublicTableState,
  ServerMessage,
} from '../shared/types/protocol';

const ROOM = 'COMP-BASALT-T3ST1';
const JOIN: CompetitiveJoinInfo = { buyIn: 1500, strikesInLast24h: 0, currentRp: 100 };

function makeHarness(timings: Partial<TableTimings> = {}, seed = 11, roomCode = ROOM, storage?: RoomStorageLike, economy = createCasualEconomyAdapter()) {
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({
    roomCode, storage, economy,
    // Separate seeded shuffle stream: clock/AFK fixtures must not depend on random bust-outs.
    deckFactory: (() => {
      const rand = createSeededRng(seed + 500);
      return () => {
        const d = createShuffledDeck().sort();
        for (let i=d.length-1; i>0; i--) {
          const j = Math.floor(rand() * (i+1));
          [d[i],d[j]] = [d[j]!,d[i]!];
        }
        return d;
      };
    })(),
    botRng: createSeededRng(seed),
    timings: {
      botThinkMs: 20,
      botArrivalMs: 0, // existing AFK and settlement fixtures need a full table
      autoStartDelayMs: 100,
      showWindowMs: 200,
      showdownHoldMs: 200,
      runoutStepMs: 50,
      ...timings,
    },
    transport: {
      send(connId, msg) {
        const list = inbox.get(connId) ?? [];
        list.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
        inbox.set(connId, list);
      },
    },
  });
  const h = {
    table,
    messages: (conn: string) => inbox.get(conn) ?? [],
    async connect(conn: string, params: Record<string, string> = {}) {
      await table.connect(conn, params);
    },
    async disconnect(conn: string) {
      await table.disconnect(conn);
    },
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    state(conn: string): PublicTableState {
      const syncs = h.messages(conn).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    errors: (conn: string) => h.messages(conn).flatMap((m) => (m.type === 'error' ? [m.code] : [])),
    settlements: (conn: string): CompetitiveSessionSettlement[] =>
      h.messages(conn).flatMap((m) => (m.type === 'competitive:sessionSettled' ? [m.settlement] : [])),
    authId(conn: string): string | null {
      const a = h.messages(conn).filter((m) => m.type === 'session:auth');
      const last = a[a.length - 1];
      return last && last.type === 'session:auth' ? last.playerId : null;
    },
    async join(conn: string, name: string, seatIndex = 0, competitive: CompetitiveJoinInfo | null = JOIN) {
      await h.send(conn, { type: 'seat:join', seatIndex, name, ...(competitive ? { competitive } : {}) });
    },
    mySeat(conn: string): number | null {
      const id = h.authId(conn);
      const seat = id ? h.state(conn).seats.find((s) => s?.playerId === id) : null;
      return seat ? seat.seatIndex : null;
    },
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
    handNo(conn: string): number {
      const id = h.state(conn).handId;
      return id ? Number(id.split('-')[0]) : 0;
    },
    /** Lets time pass; `actors` check when free, otherwise fold. Others (absent humans) let the clock run. */
    async play(ms: number, actors: string[], step = 50) {
      for (let t = 0; t < ms; t += step) {
        for (const conn of actors) {
          const seat = h.mySeat(conn);
          const s = h.state(conn);
          if (seat === null || s.activeSeatIndex !== seat || s.street === 'showdown' || s.street === 'waiting') continue;
          const me = s.seats[seat]!;
          const action = me.currentBet >= s.currentHighBet ? 'check' : 'fold';
          await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action });
        }
        await h.tick(step);
      }
    },
    /** Plays until `n` more hands have been dealt. */
    async playHands(n: number, actors: string[], watch: string) {
      const target = h.handNo(watch) + n;
      for (let i = 0; i < 4000 && h.handNo(watch) < target; i++) await h.play(50, actors);
    },
  };
  return h;
}

function assertNoLeak(h: ReturnType<typeof makeHarness>, conn: string) {
  const me = h.authId(conn);
  for (const m of h.messages(conn)) {
    if (m.type !== 'state:sync') continue;
    const raw = JSON.stringify(m.state);
    expect(raw).not.toContain('serverHoleCards');
    // The only "deck" allowed on the wire is a seat's card back (a cosmetic id), never the server's card deck.
    expect(raw.replace(/"deck":"deck_[a-z_]+"/g, '')).not.toContain('"deck"');
    expect(raw).not.toContain('botStyle');
    for (const seat of m.state.seats) {
      if (!seat || !seat.holeCards || seat.playerId === me) continue;
      const showdown = m.state.street === 'showdown' && seat.status !== 'folded';
      expect(showdown || (seat.shownCardIndices?.length ?? 0) > 0).toBe(true);
    }
  }
}

describe('competitive room config and protocol', () => {
  it('derives the tier from the COMP-<TIER>-<CODE> room id', () => {
    expect(parseCompetitiveRoomCode('COMP-BASALT-7K2PQ')).toBe('basalt');
    expect(parseCompetitiveRoomCode('comp-shogun-abc12')).toBe('shogun');
    expect(parseCompetitiveRoomCode('COMP-GOLD-7K2PQ')).toBeNull();
    expect(parseCompetitiveRoomCode('CLUB-7K2PQ')).toBeNull();
    const cfg = buildCompetitiveRoomConfig('COMP-HINOKI-AAAAA', 'hinoki');
    expect(cfg).toMatchObject({ mode: 'competitive', competitiveTierId: 'hinoki', maxSeats: 6, smallBlind: 100, bigBlind: 200, turnTimerSec: 20, allowRabbitHunt: false });
  });

  it('parses the new client messages strictly', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'table:voteKickAfk', targetSeatIndex: 2 }))).toEqual({ ok: true, msg: { type: 'table:voteKickAfk', targetSeatIndex: 2 } });
    expect(parseClientMessage(JSON.stringify({ type: 'table:voteKickAfk', targetSeatIndex: 'x' })).ok).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: 'table:confirmPresence' })).ok).toBe(true);
    const join = parseClientMessage(JSON.stringify({ type: 'seat:join', seatIndex: 0, name: 'A', competitive: JOIN }));
    expect(join.ok && join.msg.type === 'seat:join' && join.msg.competitive).toEqual(JOIN);
    expect(parseClientMessage(JSON.stringify({ type: 'seat:join', seatIndex: 0, name: 'A', competitive: { buyIn: -5, strikesInLast24h: 0, currentRp: 0 } })).ok).toBe(false);
    // Casual joins stay byte-identical.
    expect(parseClientMessage(JSON.stringify({ type: 'seat:join', seatIndex: 1, name: 'B' }))).toEqual({
      ok: true,
      msg: { type: 'seat:join', seatIndex: 1, name: 'B', playerId: undefined, seatToken: undefined, password: undefined },
    });
  });
});

describe('competitive room — table, simulated opponents, orbit commitment, AFK', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('settles a nonzero test rake and deals again', async () => {
    const s = sqliteRoomStorage();
    const economy = createCasualEconomyAdapter();
    economy.calculateRake = ({ potTotal }) => ({ rakeAmount: 1, netPotAfterRake: potTotal - 1 });
    const h = makeHarness({}, 11, ROOM, s, economy);
    try {
      await h.connect('a');
      await h.join('a', 'Alba');
      for (let i = 0; i < 400 && h.handNo('a') < 2; i++) await h.play(50, ['a']);
      expect(h.handNo('a')).toBe(2);
      expect(h.state('a').settlementError).toBeUndefined();
      expect(s.sql.exec('SELECT rake FROM room_settlements').toArray()).toEqual([{ rake: 1 }]);
      const event = JSON.parse(nextDelivery(s, Date.now())!.payload);
      expect(event.rake).toBe(1);
      expect(event.results.reduce((n: number, r: { startChips: number; endChips: number }) =>
        n + r.startChips - r.endChips, 0)).toBe(1);
    } finally { h.table.dispose(); }
  });

  it('stops after three failed writes and publishes a safe status to reconnecting clients', async () => {
    const s = sqliteRoomStorage();
    const h = makeHarness({}, 11, ROOM, s);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const write = vi.fn(() => { throw Error('private storage detail'); });
    s.transactionSync = write;
    try {
      await h.connect('a');
      await h.join('a', 'Alba');
      await h.play(10000, ['a']);
      await h.tick(60000);
      expect(write).toHaveBeenCalledTimes(3);
      await h.connect('watch');
      for (const id of ['a', 'watch']) {
        expect(h.state(id)).toMatchObject({ isPaused: true, settlementError: 'storage_error' });
        expect(JSON.stringify(h.messages(id))).not.toContain('private storage detail');
      }
      expect(nextDelivery(s, Date.now())).toBeNull();
      expect(h.handNo('a')).toBe(1);
    } finally { h.table.dispose(); error.mockRestore(); }
  });

  it('stops before the first deal with a full unsent outbox', async () => {
    const s = sqliteRoomStorage();
    const h = makeHarness({}, 11, ROOM, s);
    try {
      s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < ?)
        INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms) SELECT 't:'||i,'t','h'||i,i,1,'{}',0,0,0,NULL FROM n`, OUTBOX_LIMIT);
      await h.connect('a');
      await h.join('a', 'Alba');
      await h.tick(5000);
      expect(h.state('a')).toMatchObject({ isPaused: true, settlementError: 'outbox_full' });
      // The matchmaker must not seat anybody at a halted table.
      expect(h.table.matchFreeSeats()).toEqual([]);
      expect(h.table.matchHold({ reservationId: 'r1', playerId: 'p1', seatIndex: 5, expiresAt: Date.now() + 60000 })).toBe(false);
      expect(h.table.matchReleaseSim()).toBe(-1);
      expect(await h.table.matchFill(2)).toBe(0);
      expect(h.state('a').seats[0]?.stack).toBe(JOIN.buyIn);
      expect(h.handNo('a')).toBe(0);
      expect(s.sql.exec('SELECT count(*) AS n FROM settlement_outbox').toArray()).toEqual([{ n: OUTBOX_LIMIT }]);
    } finally { h.table.dispose(); }
  });

  it('does not migrate a private room', () => {
    const s = sqliteRoomStorage();
    makeHarness({}, 11, 'CLUB-ABCDE', s).table.dispose();
    expect(s.sql.exec("SELECT name FROM sqlite_master WHERE type='table'").toArray()).toHaveLength(0);
  });

  it.each(['before', 'after'])('persists exactly one frozen event when failing %s commit', async when => {
    const s = sqliteRoomStorage();
    const h = makeHarness({}, 11, ROOM, s);
    const original = s.transactionSync.bind(s);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let failed = false;
    s.transactionSync = fn => {
      if (failed) return original(fn);
      failed = true;
      original(() => {
        fn();
        if (when === 'before') throw Error('abort');
      });
      throw Error('lost ack');
    };
    try {
      await h.connect('a');
      await h.join('a', 'Alba');
      for (let i=0; i<200 && !failed; i++) await h.play(50, ['a']);
      expect(failed).toBe(true);
      expect(s.sql.exec('SELECT * FROM room_settlements').toArray()).toHaveLength(when === 'before' ? 0 : 1);
      await h.tick(3000);
      expect(error).toHaveBeenCalledTimes(1);
      expect(s.sql.exec('SELECT * FROM room_settlements').toArray()).toHaveLength(1);
      expect(s.sql.exec('SELECT * FROM settlement_outbox').toArray()).toHaveLength(1);
      const event = JSON.parse(nextDelivery(s, Date.now())!.payload);
      expect(event).toMatchObject({ seq: 1, pool: 'practice', instanceId: ROOM, handId: h.state('a').handId });
      expect(event.results).toHaveLength(6);
      for (const r of event.results) expect(h.state('a').seats.find(x => x?.playerId === r.playerId)?.stack).toBe(r.endChips);
    } finally { h.table.dispose(); error.mockRestore(); }
  });

  it('continues past showdown with zero chips on the connected human seat', async () => {
    const h = makeHarness();
    await h.connect('watch');
    await h.join('watch', 'Pia');
    h.table.debugServerState().seats[0]!.stack = 0;
    await h.tick(105);
    const first = h.state('watch');
    expect(first.handId).not.toBe('');
    expect(first.seats[0]?.status).toBe('sitting_out');
    await h.tick(5000);
    expect(h.handNo('watch')).toBeGreaterThan(1);
    expect(h.state('watch').seats[0]?.hasCards).toBe(false);
    h.table.dispose();
  });

  it('opens gradually with default arrival times, then deals only after the countdown', async () => {
    const h = makeHarness({ botArrivalMs: null, botThinkMs: 20000 });
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    const count = () => h.state('luis').seats.filter(Boolean).length;
    expect(count()).toBe(1);
    await h.tick(3999);
    expect(count()).toBe(1);
    await h.tick(4001);
    expect(count()).toBe(2);
    expect(h.handNo('luis')).toBe(0);
    await h.tick(7000);
    expect(count()).toBe(3);
    await h.tick(3000);
    expect(h.handNo('luis')).toBe(1);
    await h.tick(17000);
    expect(count()).toBeGreaterThanOrEqual(3);
    assertNoLeak(h, 'luis');
    h.table.dispose();
  });

  it('rechecks the free seat on a delayed arrival and waits for a new hand before dealing the newcomer in', async () => {
    const h = makeHarness({ botArrivalMs: 1000, botThinkMs: 20000 });
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.tick(500);
    await h.connect('mara');
    await h.join('mara', 'Mara', 1);
    await h.tick(500);
    const st = h.state('luis');
    expect(st.seats[1]?.name).toBe('Mara');
    expect(st.seats[2]).toMatchObject({ status: 'sitting_out', hasCards: false });
    expect(st.seats.filter(Boolean)).toHaveLength(3);
    h.table.dispose();
    await h.tick(15000);
    expect(h.state('luis').seats.filter(Boolean)).toHaveLength(3);
  });

  it('cancels the queued arrival when the only player leaves before the first hand', async () => {
    const h = makeHarness({ botArrivalMs: null });
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.send('luis', { type: 'seat:leave' });
    await h.tick(25000);
    expect(h.state('luis').seats.filter(Boolean)).toHaveLength(0);
    h.table.dispose();
  });

  it('starts 6-max with five simulated opponents and blocks host controls and rabbit hunt', async () => {
    const h = makeHarness();
    await h.connect('luis', { sb: '1', bb: '2', stack: '50', timer: '5', seats: '9' }); // setup params are ignored
    let s = h.state('luis');
    expect(s.config).toMatchObject({ mode: 'competitive', competitiveTierId: 'basalt', maxSeats: 6, smallBlind: 10, bigBlind: 20, turnTimerSec: 20 });
    expect(s.competitive).toEqual({ tierId: 'basalt', shotClockSec: 20, rabbitHuntEnabled: false });
    expect(s.seats.filter(Boolean)).toHaveLength(0); // no simulated players before a human sits down

    await h.join('luis', 'Luis', 0, null);
    expect(h.errors('luis')).toContain('COMPETITIVE_JOIN_REQUIRED');
    await h.join('luis', 'Luis', 0, { ...JOIN, buyIn: 5000 });
    expect(h.errors('luis')).toContain('BUYIN_OUT_OF_RANGE');

    await h.join('luis', 'Luis', 0);
    s = h.state('luis');
    const me = s.seats[0]!;
    expect(me.name).toBe('Luis');
    expect(me.stack).toBe(1500);
    expect(me.isHost).toBe(false);
    expect(me.competitive).toMatchObject({ sessionBuyInTotal: 1500, activeHandsPlayed: 0, requiredActiveHands: 18, commitmentFulfilled: false, escrowRp: 0, isAfk: false });
    const sims = s.seats.filter((x) => x && x.playerId !== me.playerId);
    expect(sims).toHaveLength(5);
    for (const sim of sims) {
      expect(h.table.debugServerState().seats[sim!.seatIndex]!.isBot).toBe(true);
      expect(sim).not.toHaveProperty('isBot');
      expect(sim).not.toHaveProperty('isSimulatedOpponent');
      expect(isBotName(sim!.name)).toBe(true);
      expect(sim!.stack).toBeGreaterThanOrEqual(1000);
      expect(sim!.stack).toBeLessThanOrEqual(2000);
      expect(sim!.stack % 20).toBe(0);
      expect(sim!.isHost).toBe(false);
    }

    for (const msg of [
      { type: 'admin:pause', paused: true },
      { type: 'admin:updateBlinds', smallBlind: 50, bigBlind: 100 },
      { type: 'host:setFillBots', enabled: false },
      { type: 'admin:startHand' },
      { type: 'game:requestRebuy', amount: 1000 },
      { type: 'table:revealRemainingBoard' },
    ] as ClientMessage[]) {
      await h.send('luis', msg);
    }
    expect(h.errors('luis').filter((c) => c === 'COMPETITIVE_LOCKED')).toHaveLength(6);

    await h.playHands(4, ['luis'], 'luis');
    expect(h.state('luis').config.smallBlind).toBe(10);
    expect(h.state('luis').isPaused).toBe(false);
    for (const m of h.messages('luis')) {
      if (m.type === 'state:sync') expect(m.state.canDealerRevealRemainingBoard).toBe(false);
    }
    // Ledger uses the same privacy boundary as seats.
    const ledger = h.state('luis').ledger;
    expect(ledger.length).toBeGreaterThanOrEqual(6);
    expect(ledger.some(l => 'isBot' in l || 'isSimulatedOpponent' in l)).toBe(false);
    expect(ledger.find((l) => l.name === 'Luis')!.isSimulatedOpponent).toBeFalsy();
    assertNoLeak(h, 'luis');
    h.table.dispose();
  });

  it('counts voluntary decisions as active hands, timeout hands never', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.playHands(5, ['luis'], 'luis');
    await h.play(3000, ['luis']);
    const counted = h.table.debugCompetitive(0)!.activeHands;
    expect(counted).toBeGreaterThanOrEqual(4);
    expect(h.state('luis').seats[0]!.competitive!.activeHandsPlayed).toBe(counted);

    // Now the player stops acting: every hand that reaches them times out and does not count.
    const before = h.table.debugCompetitive(0)!.activeHands;
    let timeoutHands = 0;
    for (let i = 0; i < 6 && timeoutHands < 1; i++) {
      await h.playHands(1, [], 'luis');
      timeoutHands = h.table.debugCompetitive(0)!.consecutiveTimeoutHands;
    }
    expect(timeoutHands).toBeGreaterThanOrEqual(1);
    expect(h.table.debugCompetitive(0)!.activeHands).toBeLessThanOrEqual(before + 1); // at most walks
    h.table.dispose();
  });

  it('two timeout hands in a row mark the seat AFK with a fast fold; a real action clears it', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    for (let i = 0; i < 40 && !h.table.debugCompetitive(0)!.isAfk; i++) await h.playHands(1, [], 'luis');
    expect(h.table.debugCompetitive(0)!.isAfk).toBe(true);
    expect(h.state('luis').seats[0]!.competitive).toMatchObject({ isAfk: true, canVoteKick: true });

    // Next turn: checked / folded within 250 ms instead of 20 s.
    for (let i = 0; i < 4000; i++) {
      const s = h.state('luis');
      if (s.activeSeatIndex === 0 && s.street !== 'showdown') break;
      await h.tick(25);
    }
    const s = h.state('luis');
    expect(s.activeSeatIndex).toBe(0);
    expect(s.turnDeadlineTs! - Date.now()).toBeLessThanOrEqual(250);
    await h.tick(300);
    expect(h.state('luis').activeSeatIndex).not.toBe(0);

    // "Ich bin da": AFK state and streak reset.
    await h.send('luis', { type: 'table:confirmPresence' });
    expect(h.table.debugCompetitive(0)).toMatchObject({ isAfk: false, consecutiveTimeoutHands: 0 });
    h.table.dispose();
  });

  it('never lets anyone kick an active (non-AFK) player', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.send('luis', { type: 'table:voteKickAfk', targetSeatIndex: 3 });
    expect(h.errors('luis')).toContain('NOT_AFK');
    await h.send('luis', { type: 'table:voteKickAfk', targetSeatIndex: 0 });
    expect(h.errors('luis')).toContain('BAD_KICK_TARGET');
    expect(h.state('luis').seats[3]).not.toBeNull();
    h.table.dispose();
  });

  async function twoHumansWithAfkMara() {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.connect('mara');
    await h.join('mara', 'Mara', 3);
    // Mara's seat: a simulated opponent was there; she takes it at once or right after the running hand.
    for (let i = 0; i < 400 && h.mySeat('mara') === null; i++) await h.play(50, ['luis']);
    const maraSeat = h.mySeat('mara')!;
    expect(maraSeat).not.toBeNull();
    expect(h.table.debugServerState().seats.filter((x) => x && !x.isSimulatedOpponent)).toHaveLength(2);
    h.table.debugMarkAfk(maraSeat);
    return { h, maraSeat };
  }

  it('a majority kick vote starts the 8 s grace period; "Ich bin da" cancels it', async () => {
    const { h, maraSeat } = await twoHumansWithAfkMara();
    await h.send('luis', { type: 'table:voteKickAfk', targetSeatIndex: maraSeat });
    let comp = h.state('luis').seats[maraSeat]!.competitive!;
    expect(comp.kickVotes).toHaveLength(1);
    expect(comp.kickVotesNeeded).toBe(3);
    expect(comp.afkGraceDeadlineAt).toBeNull();
    await h.play(2300, ['luis']); // simulated opponents join within 1.2–2.2 s
    comp = h.state('mara').seats[maraSeat]!.competitive!;
    expect(comp.kickVotes.length).toBeGreaterThanOrEqual(3);
    expect(comp.afkGraceDeadlineAt).not.toBeNull();
    await h.send('mara', { type: 'table:confirmPresence' });
    comp = h.state('mara').seats[maraSeat]!.competitive!;
    expect(comp).toMatchObject({ isAfk: false, kickVotes: [], afkGraceDeadlineAt: null, pendingAfkKick: false });
    await h.play(10_000, ['luis', 'mara']);
    expect(h.mySeat('mara')).toBe(maraSeat);
    expect(h.settlements('mara')).toHaveLength(0);
    h.table.dispose();
  });

  it('a kick before the orbit commitment applies the early-leave penalty', async () => {
    const { h, maraSeat } = await twoHumansWithAfkMara();
    await h.send('luis', { type: 'table:voteKickAfk', targetSeatIndex: maraSeat });
    await h.play(2300 + 8000 + 30_000, ['luis']);
    expect(h.mySeat('mara')).toBeNull();
    expect(h.errors('mara')).toContain('AFK_KICKED');
    const [st] = h.settlements('mara');
    expect(st).toMatchObject({ reason: 'afk_kick', penaltyApplied: true, commitmentFulfilled: false, severity: 'warning_first', strikeCount: 1, rpDeduction: 15, newLockDurationMs: 0 });
    expect(st!.payoutChips).toBeGreaterThanOrEqual(0);
    h.table.dispose();
  });

  it('a kick after the orbit commitment pays chips and RP normally', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.connect('mara');
    await h.join('mara', 'Mara', 3);
    for (let i = 0; i < 400 && h.mySeat('mara') === null; i++) await h.play(50, ['luis']);
    const maraSeat = h.mySeat('mara')!;
    for (let i = 0; i < 80 && h.table.debugCompetitive(maraSeat)!.activeHands < 18; i++) await h.playHands(1, ['luis', 'mara'], 'luis');
    expect(h.state('mara').seats[maraSeat]!.competitive!.commitmentFulfilled).toBe(true);
    h.table.debugMarkAfk(maraSeat);
    await h.send('luis', { type: 'table:voteKickAfk', targetSeatIndex: maraSeat });
    await h.play(2300 + 8000 + 30_000, ['luis']);
    expect(h.mySeat('mara')).toBeNull();
    const [st] = h.settlements('mara');
    expect(st).toMatchObject({ reason: 'afk_kick', penaltyApplied: false, commitmentFulfilled: true, rpDeduction: 0, escrowForfeited: 0, newLockDurationMs: 0 });
    expect(st!.rpDelta).toBe(Math.max(-100, st!.escrowRp));
    h.table.dispose();
  });

  it('remembers the best moment of a session: a won stack lost again leaves half of its RP', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.playHands(1, ['luis'], 'luis');
    const mine = () => h.state('luis').seats[0]!;
    const setStack = (chips: number) => { h.table.debugServerState().seats[0]!.stack = chips; };
    setStack(3500);
    await h.playHands(1, ['luis'], 'luis');
    const best = mine().competitive!.sessionBestNetChips;
    expect(best).toBeGreaterThan(1900);
    setStack(1500);
    await h.playHands(1, ['luis'], 'luis');
    expect(mine().competitive!.sessionBestNetChips).toBe(best);
    const shown = calculateSessionRpDelta(mine().stack - 1500, 20, getTier('basalt'), best);
    expect(mine().competitive!.escrowRp).toBe(shown);
    expect(shown).toBeGreaterThan(20);
    await h.send('luis', { type: 'seat:leave' });
    for (let i = 0; i < 200 && h.settlements('luis').length === 0; i++) await h.play(50, ['luis']);
    const [st] = h.settlements('luis');
    expect(st!.escrowRp).toBe(calculateSessionRpDelta(st!.netChips, 20, getTier('basalt'), best));
    h.table.dispose();
  });

  it('settles an early leave with the strike escalation from the profile (2nd leave = 5 min lock)', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0, { buyIn: 2000, strikesInLast24h: 1, currentRp: 100 });
    await h.playHands(2, ['luis'], 'luis');
    await h.send('luis', { type: 'seat:leave' });
    for (let i = 0; i < 200 && h.settlements('luis').length === 0; i++) await h.play(50, ['luis']);
    const [st] = h.settlements('luis');
    expect(st).toMatchObject({ reason: expect.stringMatching(/leave|broke/), penaltyApplied: true, severity: 'lock_5m', strikeCount: 2, newLockDurationMs: 5 * 60 * 1000 });
    expect(st!.buyInTotal).toBe(2000);
    expect(st!.netChips).toBe(st!.payoutChips - 2000);
    // The last human left: the simulated opponents leave the table too.
    await h.tick(2000);
    expect(h.state('luis').seats.filter(Boolean)).toHaveLength(0);
    h.table.dispose();
  });

  it('keeps a disconnected seat for 90 s: back in time = no penalty, otherwise settled as a leave', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    const pid = h.authId('luis')!;
    const token = (h.messages('luis').find((m) => m.type === 'session:auth') as Extract<ServerMessage, { type: 'session:auth' }>).seatToken;
    await h.disconnect('luis');
    await h.connect('watch');
    await h.tick(60_000);
    expect(h.state('watch').seats[0]?.playerId).toBe(pid);
    await h.connect('luis2', { pid, token });
    await h.tick(60_000);
    expect(h.state('watch').seats[0]?.playerId).toBe(pid);
    expect(h.settlements('luis2')).toHaveLength(0);

    await h.disconnect('luis2');
    await h.tick(95_000);
    expect(h.state('watch').seats.find((x) => x?.playerId === pid)).toBeUndefined();
    // The settlement waits for the player's next socket.
    await h.connect('luis3', { pid, token });
    const [st] = h.settlements('luis3');
    expect(st).toMatchObject({ reason: expect.stringMatching(/disconnect|broke/) });
    h.table.dispose();
  });

  it('has no client message that probes for server opponents', async () => {
    const h = makeHarness();
    await h.connect('luis');
    await h.join('luis', 'Luis', 0);
    await h.send('luis', { type: 'competitive:simulateAfk' } as never);
    expect(h.errors('luis')).toContain('UNKNOWN_MESSAGE');
    expect(h.state('luis').seats.filter((x) => x?.competitive?.isAfk)).toHaveLength(0);
    // Casual rooms reject the competitive-only messages.
    const casual = makeHarness({}, 3, 'CLUB-CASUAL');
    await casual.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
    await casual.send('a', { type: 'seat:join', seatIndex: 0, name: 'A' });
    await casual.send('a', { type: 'table:confirmPresence' });
    expect(casual.errors('a')).toContain('NOT_COMPETITIVE');
    expect(casual.state('a').competitive).toBeUndefined();
    expect(casual.state('a').seats[0]!.competitive).toBeUndefined();
    h.table.dispose();
    casual.table.dispose();
  });
});
