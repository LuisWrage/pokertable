import type { ServerSeatState } from '../../shared/engine/pokerEngine';
import { weakestOfThree } from '../../shared/engine/weakestCard';
import type { ClientMessage } from '../../shared/types/protocol';
import { between } from '../botProfile';
import type { PlayerMeta } from './model';
import type { Table } from './table';

/** How often a bot with the button deals three. */
const BOT_DEALS_THREE = 0.4;

/**
 * The three-card rule: before every hand the dealer chooses two or three hole cards; without an answer in time it is
 * two. With three, everybody lays one down before the betting starts, all at the same time. From then on it is a
 * normal hand with two cards.
 */
export class ThreeCards {
  /** Bots that still lay a card down, the next one first. `at` counts from the deal (ms). */
  private botMoves: Array<{ seatIndex: number; at: number }> = [];
  private elapsed = 0;
  private firstSeat = 0;
  /** Time that was left when the table was paused. */
  private leftMs: number | null = null;

  constructor(private readonly table: Table) {}

  /* ------------------------------------------ two or three? ------------------------------------------- */

  ask(dealerSeat: number): void {
    const { state, timings, botRng, clock } = this.table;
    const seat = state.seats[dealerSeat]!;
    // The last hand is over: its result no longer belongs to what is on the table.
    state.handId = '';
    state.dealerSeatIndex = dealerSeat;
    state.dealChoice = { seatIndex: dealerSeat, playerId: seat.playerId, deadlineTs: this.table.now() + timings.dealChoiceMs };
    if (this.table.isBotSeat(dealerSeat)) {
      const cards = botRng() < BOT_DEALS_THREE ? 3 : 2;
      const wait = Math.min(timings.botThinkMs ?? between([900, 2200], botRng), timings.dealChoiceMs);
      clock.schedule(wait, () => this.answer(cards));
    } else {
      clock.schedule(timings.dealChoiceMs, () => this.answer(2));
    }
  }

  handleChoice(connId: string, meta: PlayerMeta, cards: 2 | 3): void {
    const choice = this.table.state.dealChoice;
    if (!choice) return; // too late: the cards are already on their way
    if (choice.playerId !== meta.playerId) {
      this.table.sendError(connId, 'NOT_DEALER', 'Nur der Dealer wählt, wie viele Karten es gibt.');
      return;
    }
    if (!this.table.state.isPaused) this.answer(cards);
  }

  private answer(cards: 2 | 3): void {
    const { state, clock, dealing, view } = this.table;
    const choice = state.dealChoice;
    if (!choice) return;
    clock.clear();
    state.dealChoice = null;
    const stillThere = state.seats[choice.seatIndex]?.playerId === choice.playerId;
    if (!dealing.deal(stillThere ? cards : 2, stillThere ? choice.seatIndex : null)) dealing.scheduleAutoStart();
    view.broadcast();
  }

  /* -------------------------------------------- lay one down ------------------------------------------ */

  /** The three cards are dealt. `firstSeat` opens the betting afterwards. */
  begin(firstSeat: number): void {
    const { state, timings, botRng } = this.table;
    this.firstSeat = firstSeat;
    this.elapsed = 0;
    this.botMoves = this.holders()
      .filter((s) => this.table.isBotSeat(s.seatIndex))
      .map((s) => ({ seatIndex: s.seatIndex, at: Math.min(timings.botThinkMs ?? between([1600, 5200], botRng), timings.discardMs) }))
      .sort((a, b) => a.at - b.at);
    state.discard = { deadlineTs: this.table.now() + timings.discardMs };
    this.waitForNext();
  }

  handleDiscard(connId: string, meta: PlayerMeta, msg: Extract<ClientMessage, { type: 'game:discard' }>): void {
    const { hand, state } = this.table;
    const seat = this.table.seatOf(meta);
    if (hand?.phase !== 'discard' || hand.handId !== msg.handId || !seat || !this.holders().includes(seat)) return; // twice or too late
    if (state.isPaused) {
      this.table.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    this.layDown(seat, msg.cardIndex);
    this.review();
  }

  /** Everybody has two cards, or somebody left: the betting may start. */
  review(): void {
    if (this.table.hand?.phase !== 'discard' || this.holders().length > 0) return;
    this.close();
    this.table.clock.clear();
    this.table.hand.phase = 'betting';
    this.table.state.actionSeq += 1;
    this.table.betting.continue(this.firstSeat, true);
  }

  /** Whoever still holds three cards loses the weakest one: the time is up, or the hand is over. */
  close(): void {
    for (const seat of this.table.state.seats) if (seat?.serverHoleCards?.length === 3) this.layDown(seat, weakestOfThree(seat.serverHoleCards));
    this.botMoves = [];
    this.table.state.discard = null;
  }

  private holders(): ServerSeatState[] {
    return this.table.state.seats.filter((s): s is ServerSeatState => s?.serverHoleCards?.length === 3 && this.table.isLive(s));
  }

  private layDown(seat: ServerSeatState, index: number): void {
    seat.serverHoleCards = seat.serverHoleCards!.filter((_, i) => i !== index);
  }

  /** One wait after the other on the table's clock, so a pause holds the bots and the deadline alike. */
  private waitForNext(): void {
    const move = this.botMoves[0];
    const at = move?.at ?? this.table.timings.discardMs;
    const handId = this.table.hand!.handId;
    this.table.clock.schedule(Math.max(0, at - this.elapsed), () => {
      if (this.table.hand?.handId !== handId || this.table.hand.phase !== 'discard') return;
      this.elapsed = at;
      if (move) {
        this.botMoves.shift();
        const seat = this.table.state.seats[move.seatIndex];
        if (seat?.serverHoleCards?.length === 3) this.layDown(seat, weakestOfThree(seat.serverHoleCards));
      } else {
        this.close();
      }
      this.review();
      if (this.table.hand?.phase === 'discard') this.waitForNext();
      this.table.view.broadcast();
    });
  }

  /* ----------------------------------------------- pause ---------------------------------------------- */

  /** The table stopped or goes on: the deadline everybody sees stops and moves with it. */
  followPause(): void {
    const { state } = this.table;
    const open = state.dealChoice ?? state.discard;
    if (!open) return;
    let deadlineTs: number | null = null;
    if (state.isPaused) this.leftMs = Math.max(0, (open.deadlineTs ?? this.table.now()) - this.table.now());
    else deadlineTs = this.table.now() + (this.leftMs ?? 0);
    if (state.dealChoice) state.dealChoice = { ...state.dealChoice, deadlineTs };
    if (state.discard) state.discard = { deadlineTs };
  }
}
