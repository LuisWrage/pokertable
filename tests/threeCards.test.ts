import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseClientMessage } from '../party/clientMessages';
import { PokerTable } from '../party/pokerTable';
import { buildRoomConfig, parseSetupFromJson, parseSetupFromQuery } from '../party/roomConfig';
import { weakestOfThree } from '../shared/engine/weakestCard';
import { createSeededRng } from '../shared/engine/botBrain';
import type { PublicTableState, ServerMessage } from '../shared/types/protocol';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const RULE = { smallBlind: 5, bigBlind: 10, startingStack: 1000, turnTimerSec: 25, maxSeats: 6, visibility: 'public', inviteKey: 'K7P2QX', threeCardRule: true } as const;

/** Three people at a table that never fills up with guests; seat 0 is the first dealer. */
async function table(setup: object = RULE, people = 3) {
  const inbox = new Map<string, ServerMessage[]>();
  const room = new PokerTable({
    roomCode: 'CLUB-TEST3',
    botRng: createSeededRng(5),
    timings: { autoStartDelayMs: 100, showWindowMs: 100, showdownHoldMs: 100, runoutStepMs: 20, botArrivalMs: 10_000_000 },
    transport: { send: (id, msg) => void inbox.set(id, [...(inbox.get(id) ?? []), structuredClone(msg)]) },
  });
  await room.configure(setup);
  for (let i = 0; i < people; i++) {
    await room.connect(`p${i}`, { inv: RULE.inviteKey });
    await room.handleRaw(`p${i}`, JSON.stringify({ type: 'seat:join', seatIndex: i, name: `Gast ${i}` }));
  }
  const of = <T extends ServerMessage['type']>(c: string, t: T) =>
    (inbox.get(c) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === t);
  const h = {
    room, inbox,
    state: (c = 'p0'): PublicTableState => of(c, 'state:sync').at(-1)!.state,
    errors: (c: string) => of(c, 'error').map((m) => m.code),
    send: (c: string, m: object) => room.handleRaw(c, JSON.stringify(m)),
    async tick(ms: number) { await vi.advanceTimersByTimeAsync(ms); await room.idle(); },
    hole: (i: number) => room.debugServerState().seats[i]?.serverHoleCards ?? [],
    dealer: () => `p${h.state().dealerSeatIndex}`,
    discard: (i: number, cardIndex = 0) => h.send(`p${i}`, { type: 'game:discard', handId: h.state().handId, cardIndex }),
  };
  await h.send('p0', { type: 'admin:startHand' });
  await h.tick(0);
  return h;
}

describe('the rule in the room settings', () => {
  it('is off unless a public table asks for it', () => {
    expect(buildRoomConfig('CLUB-TEST3', parseSetupFromQuery({ sb: '5', vis: 'public', three: '1' })).threeCardRule).toBe(true);
    expect(buildRoomConfig('CLUB-TEST3', parseSetupFromJson({ visibility: 'public', threeCardRule: true })).threeCardRule).toBe(true);
    expect(buildRoomConfig('CLUB-TEST3', parseSetupFromQuery({ sb: '5', vis: 'public' }))).not.toHaveProperty('threeCardRule');
    expect(buildRoomConfig('CLUB-TEST3', parseSetupFromQuery({ sb: '5', three: '1' }))).not.toHaveProperty('threeCardRule');
  });

  it('switched off, the cards are dealt at once and nobody is asked', async () => {
    const h = await table({ ...RULE, threeCardRule: false });
    expect(h.state().street).toBe('preflop');
    expect(h.state().dealChoice ?? null).toBeNull();
    expect(h.hole(0)).toHaveLength(2);
  });
});

describe('the dealer chooses', () => {
  it('has three seconds, then two cards are dealt', async () => {
    const h = await table();
    expect(h.state().dealChoice).toMatchObject({ seatIndex: h.state().dealerSeatIndex, deadlineTs: Date.now() + 3000 });
    expect(h.state().street).toBe('waiting');
    await h.tick(2990);
    expect(h.state().dealChoice).not.toBeNull();
    const dealer = h.state().dealerSeatIndex;
    await h.tick(20);
    expect(h.state().dealChoice).toBeNull();
    expect(h.state().street).toBe('preflop');
    expect(h.state().dealerSeatIndex).toBe(dealer);
    expect([0, 1, 2].map((i) => h.hole(i).length)).toEqual([2, 2, 2]);
  });

  it('two cards: the betting starts at once', async () => {
    const h = await table();
    await h.send(h.dealer(), { type: 'table:chooseDeal', cards: 2 });
    expect(h.state().activeSeatIndex).not.toBeNull();
    expect(h.hole(1)).toHaveLength(2);
  });

  it('nobody else can answer, and a start in between changes nothing', async () => {
    const h = await table();
    const other = h.dealer() === 'p1' ? 'p2' : 'p1';
    await h.send(other, { type: 'table:chooseDeal', cards: 3 });
    expect(h.errors(other)).toEqual(['NOT_DEALER']);
    const before = h.state().dealChoice;
    await h.send('p0', { type: 'admin:startHand' });
    expect(h.state().dealChoice).toEqual(before);
    expect(h.state().street).toBe('waiting');
  });

  it('a dealer who gets up leaves the others a normal hand', async () => {
    const h = await table();
    const dealer = h.state().dealerSeatIndex;
    const other = `p${(dealer + 1) % 3}`;
    await h.send(`p${dealer}`, { type: 'seat:leave' });
    await h.tick(3100);
    expect(h.state(other).street).toBe('preflop');
    expect(h.state(other).dealerSeatIndex).not.toBe(dealer);
  });

  it('a pause holds the three seconds', async () => {
    const h = await table();
    await h.tick(1000);
    await h.send('p0', { type: 'admin:pause', paused: true });
    expect(h.state().dealChoice?.deadlineTs).toBeNull();
    await h.tick(20_000);
    expect(h.state().dealChoice).not.toBeNull();
    await h.send('p0', { type: 'admin:pause', paused: false });
    expect(h.state().dealChoice?.deadlineTs).toBe(Date.now() + 2000);
    await h.tick(2010);
    expect(h.state().street).toBe('preflop');
  });
});

describe('three cards', () => {
  const three = async () => {
    const h = await table();
    await h.send(h.dealer(), { type: 'table:chooseDeal', cards: 3 });
    return h;
  };

  it('everybody holds three, sees only their own, and nobody acts yet', async () => {
    const h = await three();
    const s = h.state('p1');
    expect(s.street).toBe('preflop');
    expect(s.activeSeatIndex).toBeNull();
    expect(s.discard).toEqual({ deadlineTs: Date.now() + 10_000 });
    expect(s.seats[1]!.holeCards).toHaveLength(3);
    expect(s.seats[1]!.threeCards).toBe(true);
    expect(s.seats[0]!.holeCards).toBeNull();
    expect(s.seats[0]!.threeCards).toBe(true);
  });

  it('the chosen card goes, once, and the betting starts when the last one is down', async () => {
    const h = await three();
    const [a, b, c] = h.hole(1);
    await h.discard(1, 1);
    expect(h.hole(1)).toEqual([a, c]);
    await h.discard(1, 0);
    expect(h.hole(1)).toEqual([a, c]);
    expect(h.state().seats[1]!.threeCards).toBeUndefined();
    await h.discard(0);
    expect(h.state().activeSeatIndex).toBeNull();
    await h.discard(2);
    expect(h.state().activeSeatIndex).not.toBeNull();
    expect(h.state().discard).toBeNull();
    // The card that was laid down is in nobody's message but its owner's.
    for (const other of ['p0', 'p2']) {
      const syncs = (h.inbox.get(other) ?? []).filter((m) => m.type === 'state:sync');
      expect(JSON.stringify(syncs)).not.toContain(`"${b}"`);
    }
  });

  it('after ten seconds the weakest card goes on its own', async () => {
    const h = await three();
    const held = [0, 1, 2].map((i) => h.hole(i));
    await h.tick(10_010);
    held.forEach((cards, i) => expect(h.hole(i)).toEqual(cards.filter((_, k) => k !== weakestOfThree(cards))));
    expect(h.state().activeSeatIndex).not.toBeNull();
  });

  it('a refused card index and an old hand change nothing', async () => {
    const h = await three();
    expect(parseClientMessage(JSON.stringify({ type: 'game:discard', handId: 'x', cardIndex: 3 })).ok).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: 'table:chooseDeal', cards: 4 })).ok).toBe(false);
    await h.send('p1', { type: 'game:discard', handId: 'old', cardIndex: 0 });
    expect(h.hole(1)).toHaveLength(3);
  });

  it('the others get up: the last player wins the blinds with two cards', async () => {
    const h = await three();
    await h.send('p1', { type: 'seat:leave' });
    await h.send('p2', { type: 'seat:leave' });
    expect(h.state().lastHandLog?.winners[0]?.playerId).toBe(h.state().seats[0]!.playerId);
    expect(h.state().discard).toBeNull();
    expect(h.state().seats[0]!.holeCards).toHaveLength(2);
  });
});

describe('the weakest of three', () => {
  it.each([
    [['AS', 'KD', '2C'], 2],
    [['7H', '7C', 'KD'], 2],
    [['2S', 'AH', 'AC'], 0],
    [['TS', '3D', 'JS'], 1],
  ] as const)('%j lays down number %i', (cards, index) => {
    expect(weakestOfThree(cards)).toBe(index);
  });
});
