import { evaluateHand, type SidePot } from '../../shared/engine/pokerEngine';
import type { ClientMessage } from '../../shared/types/protocol';
import { between } from '../botProfile';
import type { BettingStreet, PlayerMeta } from './model';
import type { Table } from './table';

/** How often a bot that is all-in wants to see the cards twice. */
const BOT_AGREES = 0.75;

/**
 * Private tables with `config.runTwice`: once nobody can bet any more, everybody still in the hand may agree to lay the
 * missing board cards down twice. Each time is worth half of every pot. One "no", or no answer in time, and it stays at once.
 */
export class RunTwice {
  /** Bots that still answer, the next one first. `at` counts from the question (ms). */
  private botMoves: Array<{ playerId: string; at: number; agrees: boolean }> = [];
  private elapsed = 0;
  /** Time that was left when the table was paused. */
  private leftMs: number | null = null;

  constructor(private readonly table: Table) {}

  /** The hands lie open and board cards are missing. False: nobody is asked, the board runs out. */
  ask(): boolean {
    const { state, timings, botRng } = this.table;
    if (!state.config.runTwice || this.table.tournament.isOn() || state.board.length >= 5) return false;
    const metas = this.table.liveContribs().map((c) => this.table.players.get(c.playerId));
    if (metas.some((m) => !m || m.leavePending || (!m.isBot && m.connIds.size === 0)) || metas.every((m) => m!.isBot)) return false;
    this.elapsed = 0;
    this.botMoves = metas
      .filter((m) => m!.isBot)
      .map((m) => ({ playerId: m!.playerId, at: Math.min(timings.botThinkMs ?? between([900, 2600], botRng), timings.runTwiceMs), agrees: botRng() < BOT_AGREES }))
      .sort((a, b) => a.at - b.at);
    state.twiceOffer = { deadlineTs: this.table.now() + timings.runTwiceMs, waiting: metas.map((m) => m!.playerId) };
    this.waitForNext();
    return true;
  }

  handleAnswer(connId: string, meta: PlayerMeta, msg: Extract<ClientMessage, { type: 'table:runTwice' }>): void {
    const { hand, state } = this.table;
    if (!state.twiceOffer?.waiting.includes(meta.playerId) || hand?.handId !== msg.handId) return; // twice or too late
    if (state.isPaused) {
      this.table.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    this.answer(meta.playerId, msg.twice);
  }

  private answer(playerId: string, agrees: boolean): void {
    const offer = this.table.state.twiceOffer!;
    const waiting = offer.waiting.filter((id) => id !== playerId);
    if (agrees && waiting.length > 0) {
      this.table.state.twiceOffer = { ...offer, waiting };
      return;
    }
    this.decide(agrees);
  }

  private decide(twice: boolean): void {
    const { state, clock, dealing } = this.table;
    clock.clear();
    state.twiceOffer = null;
    this.botMoves = [];
    if (twice) {
      this.table.hand!.twice = { street: state.street as BettingStreet, board: [...state.board], first: null };
      state.twice = { run: 1, winners: null };
    }
    dealing.runOut();
  }

  /** One wait after the other on the table's clock, so a pause holds the bots and the deadline alike. */
  private waitForNext(): void {
    const move = this.botMoves[0];
    const at = move?.at ?? this.table.timings.runTwiceMs;
    const { handId } = this.table.hand!;
    this.table.clock.schedule(Math.max(0, at - this.elapsed), () => {
      if (this.table.hand?.handId !== handId || !this.table.state.twiceOffer) return;
      this.elapsed = at;
      if (move) {
        this.botMoves.shift();
        this.answer(move.playerId, move.agrees);
      } else {
        this.decide(false);
      }
      if (this.table.state.twiceOffer) this.waitForNext();
      this.table.view.broadcast();
    });
  }

  /** The first board is complete: who takes that half. */
  closeFirst(): void {
    const { state } = this.table;
    const hand = this.table.hand!;
    const scores = new Map<string, number>();
    const names = new Map<string, string>();
    for (const c of this.table.liveContribs()) {
      const seat = state.seats[c.seatIndex]!;
      const made = evaluateHand([...(seat.serverHoleCards ?? []), ...state.board]);
      scores.set(c.playerId, made.score);
      names.set(c.playerId, made.name);
      seat.lastActionLabel = made.name;
    }
    hand.twice!.first = { board: [...state.board], scores, names };
    const winners = new Set(this.table.handEnd.share(halfOf(this.table.handEnd.computePots(), 0), scores).map((p) => p.playerId));
    state.twice = { run: 1, winners: [...winners].map((playerId) => ({ playerId, name: hand.names.get(playerId)!, hand: names.get(playerId)! })) };
  }

  /** The cards of the first time go, the ones everybody had seen before stay. */
  openSecond(): void {
    const { hand, state } = this.table;
    const { street, board } = hand!.twice!;
    Object.assign(state, { street, board: [...board], twice: { run: 2, winners: state.twice!.winners } });
    state.actionSeq += 1;
    for (const c of this.table.liveContribs()) state.seats[c.seatIndex]!.lastActionLabel = undefined;
  }

  followPause(): void {
    const { state } = this.table;
    if (!state.twiceOffer) return;
    if (state.isPaused) this.leftMs = Math.max(0, (state.twiceOffer.deadlineTs ?? this.table.now()) - this.table.now());
    state.twiceOffer = { ...state.twiceOffer, deadlineTs: state.isPaused ? null : this.table.now() + (this.leftMs ?? 0) };
  }
}

/** What each pot is worth at the first (0) or second (1) time. An odd chip belongs to the first. */
export function halfOf(pots: readonly SidePot[], run: 0 | 1): SidePot[] {
  return pots.map((pot) => ({ ...pot, amount: run === 0 ? Math.ceil(pot.amount / 2) : Math.floor(pot.amount / 2) }));
}
