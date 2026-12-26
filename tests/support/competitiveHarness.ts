/**
 * Minimal competitive room harness for the transport tests (fake timers, seeded deck and bots, real
 * party/pokerTable.ts). Mirrors makeHarness in tests/competitiveRoom.test.ts without its extra helpers.
 */
import { vi } from 'vitest';
import { PokerTable } from '../../party/pokerTable';
import { bracketOfCode } from '../../party/roomConfig';
import type { TableTimings } from '../../party/table/options';
import type { RoomStorageLike } from '../../party/persistence/outbox';
import { createCasualEconomyAdapter } from '../../shared/engine/economyHooks';
import { randomFrom } from '../../shared/utils/seededRandom';
import { createShuffledDeck } from '../../shared/engine/pokerEngine';
import type { ClientMessage, CompetitiveJoinInfo, PublicTableState, ServerMessage } from '../../shared/types/protocol';

export const JOIN: CompetitiveJoinInfo = { buyIn: 1500, strikesInLast24h: 0, currentRp: 100 };

export function competitiveHarness(o: { roomCode?: string; storage?: RoomStorageLike; seed?: number; onSettled?: () => void;
  timings?: Partial<TableTimings>; Table?: typeof PokerTable } = {}) {
  const seed = o.seed ?? 11;
  const inbox = new Map<string, ServerMessage[]>();
  const table = new (o.Table ?? PokerTable)({
    roomCode: o.roomCode ?? 'COMP-BASALT-TR4NS', storage: o.storage, onSettled: o.onSettled,
    economy: createCasualEconomyAdapter(),
    deckFactory: (() => {
      const rand = randomFrom(seed + 500);
      return () => {
        const d = createShuffledDeck().sort();
        for (let i = d.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [d[i], d[j]] = [d[j], d[i]];
        }
        return d;
      };
    })(),
    botRng: randomFrom(seed),
    logger: { error: () => {} },
    timings: { botThinkMs: 20, botArrivalMs: 0, autoStartDelayMs: 100, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 50, ...o.timings },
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
    connect: (conn: string) => table.connect(conn, {}),
    send: (conn: string, msg: ClientMessage) => table.handleRaw(conn, JSON.stringify(msg)),
    state(conn: string): PublicTableState {
      const syncs = h.messages(conn).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    authId(conn: string): string | null {
      const a = h.messages(conn).filter((m) => m.type === 'session:auth');
      const last = a[a.length - 1];
      return last && last.type === 'session:auth' ? last.playerId : null;
    },
    /** A table of the matchmaker holds the chair first, as it does for everybody who comes from the lobby. */
    join(conn: string, name: string, seatIndex = 0) {
      const matchReservationId = bracketOfCode(o.roomCode ?? '') ? `r-${conn}` : undefined;
      if (matchReservationId) table.matchHold({ reservationId: matchReservationId, playerId: conn, seatIndex, expiresAt: Date.now() + 60_000 });
      return h.send(conn, { type: 'seat:join', seatIndex, name, competitive: JOIN, matchReservationId });
    },
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
    handNo(conn: string): number {
      const id = h.state(conn).handId;
      return id ? Number(id.split('-')[0]) : 0;
    },
    /** The human checks when free, otherwise folds; bots play on their own. */
    async play(ms: number, conn: string, step = 50) {
      for (let t = 0; t < ms; t += step) {
        const id = h.authId(conn);
        const s = h.state(conn);
        const seat = s.seats.find((x) => x?.playerId === id);
        if (seat && s.activeSeatIndex === seat.seatIndex && s.street !== 'showdown' && s.street !== 'waiting') {
          const action = seat.currentBet >= s.currentHighBet ? 'check' : 'fold';
          await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action });
        }
        await h.tick(step);
      }
    },
    async playHands(n: number, conn: string, each?: () => Promise<void>) {
      const target = h.handNo(conn) + n;
      for (let i = 0; i < 20000 && h.handNo(conn) < target; i++) {
        await h.play(50, conn);
        if (each) await each();
      }
    },
  };
  return h;
}
