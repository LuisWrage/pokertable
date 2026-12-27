import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import {
  buildSidePots,
  createShuffledDeck,
  distributeShowdownPots,
  evaluateHand,
  type PotContribution,
} from '../shared/engine/pokerEngine';
import type { Table } from '../party/table/table';
import type { CosmeticLoadout } from '../shared/cosmetics/loadout';
import type { CardCode, ClientMessage, PublicTableState, ServerMessage } from '../shared/types/protocol';
import { randomFrom } from '../shared/utils/seededRandom';

/** Hands per table size. SIM_HANDS=20000 plays a long run before a release. */
const HANDS = Number(process.env.SIM_HANDS ?? 400);

/** Invite key of the public table, so that the first guest is its host. */
const KEY = 'K7P2QX';
const RANKS = '23456789TJQKA';

/** Reference evaluator: names the best of all 21 five-card hands by the rule book, without the engine's shortcuts. */
function referenceScore(seven: CardCode[]): number[] {
  let best: number[] = [];
  for (let a = 0; a < 7; a++) {
    for (let b = a + 1; b < 7; b++) {
      const five = seven.filter((_, i) => i !== a && i !== b);
      const ranks = five.map((c) => RANKS.indexOf(c[0]) + 2).sort((x, y) => y - x);
      const count = new Map<number, number>();
      for (const r of ranks) count.set(r, (count.get(r) ?? 0) + 1);
      const groups = [...count].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
      const shape = groups.map((g) => g[1]).join('');
      const flush = five.every((c) => c[1] === five[0][1]);
      const wheel = ranks.join() === '14,5,4,3,2';
      const straight = wheel || (groups.length === 5 && ranks[0] - ranks[4] === 4);
      const order = wheel ? [5] : straight ? [ranks[0]] : groups.map((g) => g[0]);
      const category = straight && flush ? 8 : shape === '41' ? 7 : shape === '32' ? 6 : flush ? 5 : straight ? 4
        : shape === '311' ? 3 : shape === '221' ? 2 : shape === '2111' ? 1 : 0;
      const score = [category, ...order];
      if (compare(score, best) > 0) best = score;
    }
  }
  return best;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d) return Math.sign(d);
  }
  return 0;
}

describe('hand ranking against a rule-book reference', () => {
  it('orders 4,000 random pairs of seven-card hands the same way', () => {
    for (let n = 0; n < 4000; n++) {
      const deck = createShuffledDeck();
      const board = deck.slice(0, 5);
      const a = [...board, deck[5], deck[6]];
      const b = [...board, deck[7], deck[8]];
      const engine = Math.sign(evaluateHand(a).score - evaluateHand(b).score);
      expect(engine, `${a.join(' ')} against ${b.join(' ')}`).toBe(compare(referenceScore(a), referenceScore(b)));
      expect(evaluateHand(a).category).toBe(referenceScore(a)[0]);
    }
  });
});

describe('pots against a chip-by-chip reference', () => {
  it('pays every level to the best hand that reached it, odd chips clockwise from the button', () => {
    const rng = randomFrom(11);
    for (let n = 0; n < 3000; n++) {
      const seats = 2 + Math.floor(rng() * 8);
      const dealer = Math.floor(rng() * seats);
      const contributions: PotContribution[] = Array.from({ length: seats }, (_, i) => ({
        playerId: `p${i}`, seatIndex: i, committed: 1 + Math.floor(rng() * 40), folded: rng() < 0.35,
      }));
      // The biggest contribution is always live at a showdown: an unmatched top goes back before the pots are built.
      const top = Math.max(...contributions.map((c) => c.committed));
      for (const c of contributions) if (c.committed === top) c.folded = false;
      const scores = new Map(contributions.map((c) => [c.playerId, Math.floor(rng() * 4)]));
      const pots = buildSidePots(contributions);
      const paid = new Map(distributeShowdownPots(
        pots, scores, new Map(contributions.map((c) => [c.playerId, c.seatIndex])), dealer, seats,
      ).map((p) => [p.playerId, p.amount]));

      const total = contributions.reduce((sum, c) => sum + c.committed, 0);
      expect([...paid.values()].reduce((a, b) => a + b, 0)).toBe(total);
      for (const pot of pots) {
        const best = Math.max(...pot.eligiblePlayerIds.map((id) => scores.get(id)!));
        const winners = pot.eligiblePlayerIds.filter((id) => scores.get(id) === best);
        for (const id of pot.eligiblePlayerIds) if (!winners.includes(id) && pots.length === 1) expect(paid.get(id)).toBeUndefined();
        for (const id of winners) expect(paid.get(id)!).toBeGreaterThanOrEqual(Math.floor(pot.amount / winners.length));
      }
    }
  });
});

/** A table whose players press random buttons: legal moves, illegal amounts, leaving, sitting out, being removed. */
class RandomTable {
  readonly table: PokerTable;
  readonly views = new Map<string, PublicTableState>();
  readonly leaks: string[] = [];
  readonly failures: unknown[] = [];
  private readonly rng: () => number;
  private guests = 0;
  private bought = 0;
  private takenHome = 0;

  constructor(private readonly seats: number, seed: number, private readonly threeCardRule = false, private readonly party = false) {
    this.rng = randomFrom(seed);
    const bank = createCasualEconomyAdapter();
    this.table = new PokerTable({
      economy: {
        ...bank,
        onPlayerBuyIn: async (buyIn) => {
          const result = await bank.onPlayerBuyIn(buyIn);
          this.bought += result.grantedStack;
          return result;
        },
        onPlayerCashOut: async (cashOut) => {
          this.takenHome += cashOut.remainingStack;
          return bank.onPlayerCashOut(cashOut);
        },
      },
      roomCode: 'CLUB-SIM22',
      logger: { error: (...args: unknown[]) => this.failures.push(args) },
      timings: { showWindowMs: 10, showdownHoldMs: 10, runoutStepMs: 10, autoStartDelayMs: 10, rabbitHuntHoldMs: 10, dealChoiceMs: 40, discardMs: 60, botArrivalMs: 1e9, ...(party ? { botThinkMs: 5, reconnectGraceMs: 30_000 } : {}) },
      botRng: randomFrom(seed + 1),
      transport: {
        send: (conn, msg) => this.receive(conn, msg),
      },
    });
    if (party) this.countFriends();
  }

  /** Simulated friends bring their chips without the bank and take them home again. */
  private countFriends(): void {
    const { bots, players, seating } = (this.table as unknown as { table: Table }).table;
    const { add, rebuyBusted } = bots;
    const { vacate } = seating;
    const friendsPaid = () => [...players.values()].reduce((sum, m) => sum + (m.isBot ? m.totalBuyIn : 0), 0);
    bots.rebuyBusted = () => {
      const before = friendsPaid();
      rebuyBusted.call(bots);
      this.bought += friendsPaid() - before;
    };
    bots.add = (seatIndex, friend) => {
      add.call(bots, seatIndex, friend);
      this.bought += this.table.debugServerState().seats[seatIndex]!.stack;
      this.friendsSeated += 1;
    };
    seating.vacate = (meta) => {
      const remaining = vacate.call(seating, meta);
      if (meta.isBot) this.takenHome += remaining;
      return remaining;
    };
  }
  friendsSeated = 0;
  swipedAway = 0;

  private receive(conn: string, msg: ServerMessage): void {
    if (msg.type === 'session:auth') this.tokens.set(msg.playerId, msg.seatToken);
    if (msg.type !== 'state:sync') return;
    this.views.set(conn, msg.state);
    const own = this.players.get(conn);
    for (const seat of msg.state.seats) {
      if (!seat || seat.playerId === own || !seat.holeCards || msg.state.street === 'showdown') continue;
      const shown = seat.shownCardIndices ?? [];
      if (seat.holeCards.some((card, i) => card && !shown.includes(i))) this.leaks.push(`${conn} saw ${seat.name} in ${msg.state.handId}`);
    }
    if (msg.state.activeSeatIndex !== null && msg.state.seats.some((seat) => seat?.threeCards || (seat?.holeCards?.length ?? 2) !== 2)) {
      this.leaks.push(`betting with three cards in ${msg.state.handId}`);
    }
    if ('deck' in msg.state) this.leaks.push(`${conn} received the deck`);
  }

  readonly players = new Map<string, string>();
  private readonly tokens = new Map<string, string>();

  private pick<T>(items: T[]): T {
    return items[Math.floor(this.rng() * items.length)];
  }

  async open(): Promise<void> {
    await this.table.configure({ smallBlind: 5, bigBlind: 10, startingStack: 200, turnTimerSec: 15, maxSeats: this.seats,
      ...(this.threeCardRule ? { visibility: 'public', inviteKey: KEY, threeCardRule: true } : {}) });
    for (let i = 0; i < this.seats; i++) await this.join(i);
  }

  /** A free chair goes to somebody who got up earlier (and brings their chips back) or to a new guest. */
  private async join(seatIndex: number): Promise<void> {
    const seated = new Set(this.table.debugServerState().seats.map((x) => x?.playerId));
    const standing = [...this.players].filter(([, id]) => !seated.has(id)).map(([conn]) => conn);
    let conn = `c${this.guests + 1}`;
    if (standing.length && this.rng() < 0.5) {
      conn = this.pick(standing);
    } else {
      this.guests += 1;
      await this.table.connect(conn, { inv: KEY });
    }
    if (standing.length > 5) {
      await this.table.disconnect(standing[0]);
      this.players.delete(standing[0]);
      if (conn === standing[0]) return;
    }
    await this.table.handleMessage(conn, { type: 'seat:join', seatIndex, name: `Gast ${conn}` });
    const seat = this.table.debugServerState().seats[seatIndex];
    if (seat) this.players.set(conn, seat.playerId);
  }

  /** Null: a simulated friend, or somebody whose browser is gone. */
  private browserOf(playerId: string): string | null {
    return [...this.players].filter(([, id]) => id === playerId).at(-1)?.[0] ?? null;
  }

  private connOf(playerId: string): string {
    return this.browserOf(playerId)!;
  }

  /** Every chip that was bought and not taken home is in a stack or in the pot. */
  async check(): Promise<void> {
    await this.table.idle();
    const s = this.table.debugServerState();
    this.table.viewFor(null); // refreshes the ledger
    const rows = new Map(s.ledger.map((row) => [row.playerId, row]));
    const seated = s.seats.filter((x) => x !== null);
    const live = s.potTotal > 0;
    const stacks = seated.reduce((sum, x) => sum + (rows.get(x.playerId)?.currentStack ?? 0) - (live ? x.totalCommitted : 0), 0);
    expect(stacks + s.potTotal, `chips in ${s.handId} on the ${s.street}`).toBe(this.bought - this.takenHome);
    for (const seat of seated) {
      expect(Number.isInteger(seat.stack) && seat.stack >= 0, `${seat.name} has ${seat.stack}`).toBe(true);
    }
    expect(this.leaks).toEqual([]);
    expect(this.failures).toEqual([]);
  }

  private async act(): Promise<void> {
    const s = this.table.debugServerState();
    const { handId, actionSeq } = s;
    const seat = s.seats[s.activeSeatIndex!]!;
    if (!this.browserOf(seat.playerId)) {
      // A friend thinks for a moment, a browser that is gone lets the clock run out.
      await vi.advanceTimersByTimeAsync(20);
      return;
    }
    const conn = this.connOf(seat.playerId);
    const toCall = s.currentHighBet - seat.currentBet;
    const send = (action: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin', amount?: number) =>
      this.table.handleMessage(conn, { type: 'game:action', handId, actionSeq, action, amount });
    const roll = this.rng();
    if (roll < 0.04) {
      await send(this.pick(['bet', 'raise']), this.pick([1, s.currentHighBet, s.currentHighBet + 1, 999_999]));
    } else if (roll < 0.16) {
      await send('allin');
    } else if (roll < 0.34) {
      const max = seat.currentBet + seat.stack;
      const to = Math.min(max, s.minRaiseTo + Math.floor(this.rng() * 3 * s.config.bigBlind));
      await send(s.currentHighBet === 0 ? 'bet' : 'raise', to);
    } else if (roll < 0.5 && toCall > 0) {
      await send('fold');
    }
    // Whatever was refused above is answered with the plain move, so every turn ends.
    const moved = () => s.handId !== handId || s.actionSeq > actionSeq || s.activeSeatIndex === null;
    if (!moved()) await send(toCall > 0 ? 'call' : 'check');
    expect(moved(), `${seat.name} is stuck in ${handId}`).toBe(true);
  }

  /** Three-card rule: the dealer answers or lets the time run out, and everybody lays a card down or does not. */
  private async layDown(): Promise<void> {
    const s = this.table.debugServerState();
    const choice = s.dealChoice;
    if (choice && this.rng() < 0.6 && s.seats[choice.seatIndex]?.playerId === choice.playerId) {
      await this.table.handleMessage(this.connOf(choice.playerId), { type: 'table:chooseDeal', cards: this.pick([2, 3, 3]) });
      return;
    }
    const holding = s.seats.filter((x) => x?.serverHoleCards?.length === 3);
    if (s.discard && holding.length && this.rng() < 0.8) {
      this.threeCardHands.add(s.handId);
      const seat = this.pick(holding)!;
      await this.table.handleMessage(this.connOf(seat.playerId), { type: 'game:discard', handId: s.handId, cardIndex: this.pick([0, 1, 2]) });
      return;
    }
    await vi.advanceTimersByTimeAsync(20);
  }

  readonly threeCardHands = new Set<string>();

  private async disturb(): Promise<void> {
    const s = this.table.debugServerState();
    const seated = s.seats.filter((x) => x !== null && !!this.browserOf(x.playerId)) as NonNullable<(typeof s.seats)[number]>[];
    if (!seated.length) return;
    if (this.party && this.rng() < 0.4) return this.partyMoves(this.connOf(this.pick(seated).playerId));
    const host = seated.find((x) => x.isHost);
    const someone = this.pick(seated);
    const conn = this.connOf(someone.playerId);
    const messages: ClientMessage[] = [
      { type: 'seat:sitOut', sittingOut: true },
      { type: 'seat:leave' },
      { type: 'game:showCards', handId: s.handId, mode: 'both' },
      { type: 'table:revealRemainingBoard' },
    ];
    if (host && host !== someone && this.rng() < 0.3) {
      await this.table.handleMessage(this.connOf(host.playerId), { type: 'admin:kick', playerId: someone.playerId });
    } else {
      await this.table.handleMessage(conn, this.pick(messages));
    }
  }

  /** Friends arrive and are called away, looks change, and somebody swipes to the next table in the middle of a hand. */
  private async partyMoves(conn: string): Promise<void> {
    const friend = this.pick(['Mina', 'Kenji', 'mondfuchs_12']);
    const roll = this.rng();
    if (roll < 0.3) {
      await this.table.bringAlong([friend]);
    } else if (roll < 0.45) {
      await this.table.sendAway([friend]);
    } else if (roll < 0.7) {
      const loadout = this.pick<CosmeticLoadout>([{}, { deck: 'deck_indigo_wave' }, { frame: 'frame_snow', chips: 'chips_pearl' }]);
      await this.table.handleMessage(conn, { type: 'cosmetics:equip', loadout });
    } else {
      this.players.delete(conn);
      this.swipedAway += 1;
      await this.table.disconnect(conn);
    }
  }

  /** Between hands: busted players buy in again, sitting-out players return, free chairs are taken. */
  private async refill(): Promise<void> {
    const s = this.table.debugServerState();
    const host = s.seats.find((x) => x?.isHost);
    for (let i = 0; i < s.seats.length; i++) {
      const seat = s.seats[i];
      if (!seat) {
        await this.join(i);
        continue;
      }
      const conn = this.browserOf(seat.playerId);
      if (!conn) {
        if (host && this.browserOf(host.playerId) && s.pendingRebuys.some((r) => r.playerId === seat.playerId)) {
          await this.table.handleMessage(this.connOf(host.playerId), { type: 'admin:approveRebuy', playerId: seat.playerId, approved: this.rng() < 0.7 });
        }
        // Swiped back after a while: the chair is still theirs.
        if (this.tokens.has(seat.playerId) && this.rng() < 0.2) {
          const back = `c${++this.guests}`;
          this.players.set(back, seat.playerId);
          await this.table.connect(back, { inv: KEY, pid: seat.playerId, token: this.tokens.get(seat.playerId)! });
        }
        continue;
      }
      if (seat.stack === 0 && host && this.browserOf(host.playerId)) {
        await this.table.handleMessage(conn, { type: 'game:requestRebuy', amount: 1 + Math.floor(this.rng() * 600) });
        await this.table.handleMessage(this.connOf(host.playerId), { type: 'admin:approveRebuy', playerId: seat.playerId, approved: true });
      }
      if (seat.status === 'sitting_out') await this.table.handleMessage(conn, { type: 'seat:sitOut', sittingOut: false });
    }
  }

  /** At least `hands` hands, and up to three times as many until chance has brought `enough` of what is to be seen. */
  async play(hands: number, enough = () => true): Promise<{ completed: number; showdowns: number; sidePots: number; uncalled: number }> {
    const seen = { completed: 0, showdowns: 0, sidePots: 0, uncalled: 0 };
    let last = '';
    let idle = 0;
    const host = this.table.debugServerState().seats.find((x) => x?.isHost)!;
    await this.table.handleMessage(this.connOf(host.playerId), { type: 'admin:startHand' });
    while (seen.completed < hands || (!enough() && seen.completed < 3 * hands)) {
      await this.check();
      const s = this.table.debugServerState();
      if (s.lastHandLog && s.lastHandLog.handId !== last) {
        last = s.lastHandLog.handId;
        idle = 0;
        seen.completed += 1;
        if (s.street === 'showdown') seen.showdowns += 1;
        if (s.lastHandLog.uncalledReturn) seen.uncalled += 1;
        await this.refill();
      }
      if (s.sidePots.length > 1) seen.sidePots += 1;
      if (this.rng() < 0.03) await this.disturb();
      if (this.table.debugServerState().activeSeatIndex !== null) await this.act();
      else await this.layDown();
      idle += 1;
      // Two seats left empty by swipers wait for their clocks and for the grace period.
      expect(idle, `no hand ended for ${idle} steps after ${last}`).toBeLessThan(this.party ? 20_000 : 400);
      if (this.table.debugServerState().street === 'waiting') await this.refill();
    }
    return seen;
  }
}

describe('random hands at a real table', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each([2, 3, 6, 9])('%i seats: chips are conserved after every step and every hand ends', async (seats) => {
    const sim = new RandomTable(seats, seats * 101);
    await sim.open();
    const seen = await sim.play(HANDS);
    sim.table.dispose();
    expect(seen.completed).toBe(HANDS);
    expect(seen.showdowns).toBeGreaterThan(HANDS / 20);
    expect(seen.uncalled).toBeGreaterThan(0);
    if (seats > 2) expect(seen.sidePots).toBeGreaterThan(0);
  }, 600_000);

  it.each([2, 6, 9])('%i seats with the three-card rule: the same holds, and betting starts with two cards each', async (seats) => {
    const sim = new RandomTable(seats, seats * 77, true);
    await sim.open();
    const seen = await sim.play(HANDS);
    sim.table.dispose();
    expect(seen.completed).toBe(HANDS);
    expect(seen.showdowns).toBeGreaterThan(HANDS / 20);
    expect(sim.threeCardHands.size).toBeGreaterThan(HANDS / 10);
  }, 600_000);

  it.each([[4, false], [6, true]] as const)('%i seats with friends who come and go and people who swipe away (three-card rule: %s)', async (seats, threeCardRule) => {
    const sim = new RandomTable(seats, seats * 53, threeCardRule, true);
    await sim.open();
    const seen = await sim.play(HANDS, () => sim.friendsSeated > 2 && sim.swipedAway > 5);
    sim.table.dispose();
    expect(seen.completed).toBeGreaterThanOrEqual(HANDS);
    expect(sim.friendsSeated).toBeGreaterThan(2);
    expect(sim.swipedAway).toBeGreaterThan(5);
  }, 600_000);
});
