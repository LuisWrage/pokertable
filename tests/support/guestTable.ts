/** A private table with a watcher and guests c0, c1, …, whose cards can be chosen and whose messages are kept. */
import { vi } from 'vitest';
import { PokerTable } from '../../party/pokerTable';
import type { HandShelf } from '../../party/table/keptHands';
import { createShuffledDeck } from '../../shared/engine/pokerEngine';
import type { HandReplay } from '../../shared/replay/handReplay';
import type { CardCode, ClientMessage, KeptHand, ServerMessage } from '../../shared/types/protocol';
import { randomFrom } from '../../shared/utils/seededRandom';

/** `cards`: hole cards in deal order (left of the button first), then the board. Burn cards come from the rest. */
export function deckOf(holes: string[], board: string): CardCode[] {
  const split = (s: string) => s.split(' ') as CardCode[];
  const hands = holes.map(split);
  const middle = split(board);
  const rest = createShuffledDeck().sort().filter((c) => !hands.flat().includes(c) && !middle.includes(c));
  return [...hands.map((h) => h[0]), ...hands.map((h) => h[1]), rest.shift()!, ...middle.slice(0, 3), rest.shift()!, middle[3], rest.shift()!, middle[4], ...rest];
}

export async function openTable({ seats = 3, stack = 200, decks = [] as CardCode[][], seed = 1, tournamentMin = undefined as number | undefined, runTwice = false } = {}) {
  const inbox = new Map<string, ServerMessage[]>();
  const shelf: Array<{ replay: HandReplay; people: string[] }> = [];
  const handShelf: HandShelf = {
    put: async (replay, people) => {
      shelf.push({ replay: JSON.parse(JSON.stringify(replay)) as HandReplay, people: [...people].sort(([a], [b]) => a - b).map(([, p]) => p.name) });
      return { id: `LINK${shelf.length}`, key: null };
    },
  };
  const random = randomFrom(seed);
  const table = new PokerTable({
    roomCode: 'CLUB-REP22', handShelf,
    deckFactory: () => decks.shift() ?? createShuffledDeck().sort().map((c) => [random(), c] as const).sort((a, b) => a[0] - b[0]).map(([, c]) => c),
    timings: { showWindowMs: 100, showdownHoldMs: 100, runoutStepMs: 10, autoStartDelayMs: 10, rabbitHuntHoldMs: 100 },
    transport: { send: (conn, msg) => void inbox.set(conn, [...(inbox.get(conn) ?? []), JSON.parse(JSON.stringify(msg)) as ServerMessage]) },
  });
  await table.configure({ smallBlind: 5, bigBlind: 10, startingStack: stack, turnTimerSec: 25, maxSeats: seats, tournamentMin, runTwice });
  await table.connect('watcher');
  for (let i = 0; i < seats; i++) {
    await table.connect(`c${i}`);
    await table.handleMessage(`c${i}`, { type: 'seat:join', seatIndex: i, name: `Gast ${i}` });
  }
  const h = {
    table, shelf, random,
    state: () => table.debugServerState(),
    send: (conn: string, msg: ClientMessage) => table.handleMessage(conn, msg),
    act: (action: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin', amount?: number) => {
      const s = h.state();
      return h.send(`c${s.activeSeatIndex}`, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action, amount });
    },
    of: <T extends ServerMessage['type']>(conn: string, type: T) => (inbox.get(conn) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type),
    tick: async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
    share: async (seat: number, own: boolean, handId = h.state().handId) => {
      await h.send(`c${seat}`, { type: 'hand:share', handId, own });
      await h.tick(0);
      return shelf.at(-1)!;
    },
    moment: (seat: number): KeptHand | undefined => h.of(`c${seat}`, 'hand:moment').at(-1)?.hand,
  };
  await h.send('c0', { type: 'admin:startHand' });
  await h.tick(10);
  return h;
}
