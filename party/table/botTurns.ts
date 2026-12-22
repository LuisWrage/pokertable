import {
  decideBotAction,
  legalizeBotAction,
  type BotDecision,
  type BotDecisionContext,
  type BotPosition,
  type BotStreet,
} from '../../src/engine/botBrain';
import type { ServerSeatState } from '../../src/engine/pokerEngine';
import { between, thinkMs, varyMove } from '../botProfile';
import { practiceMove } from '../botSkill';
import type { PokerTable } from '../pokerTable';
import type { PlayerMeta } from './model';

/** The turn of a bot: it decides at once, acts after a thinking pause and goes through the same rules as a person. */
export class BotTurns {
  /** Pending bot move of the active seat. Cleared with the turn timer (hand end, pause, reset, dispose). */
  timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: PokerTable) {}

  /** Position class of a dealt-in seat, counted clockwise from the small blind. */
  private position(seatIndex: number): BotPosition {
    const hand = this.table.hand!;
    const dealtIn = new Set([...hand.contrib.values()].map((c) => c.seatIndex));
    const order = this.table.clockwiseFrom((hand.dealerSeat + 1) % this.table.state.config.maxSeats).filter((i) => dealtIn.has(i));
    const n = order.length;
    if (n <= 2) return seatIndex === hand.dealerSeat ? 'late' : 'blinds';
    const i = order.indexOf(seatIndex);
    if (seatIndex === hand.dealerSeat) return 'late';
    if (seatIndex === hand.sbSeat || seatIndex === hand.bbSeat) return 'blinds';
    const fromButton = n - 1 - i;
    if (fromButton <= 1) return 'late';
    return i - 2 < Math.ceil((n - 2) / 3) ? 'early' : 'middle';
  }

  private context(seat: ServerSeatState, meta: PlayerMeta): BotDecisionContext {
    const hand = this.table.hand!;
    return {
      style: meta.profile?.style ?? 'tag',
      holeCards: [...(seat.serverHoleCards ?? [])],
      board: [...this.table.state.board],
      street: this.table.state.street as BotStreet,
      pot: this.table.committedTotal(),
      currentBet: seat.currentBet,
      currentHighBet: this.table.state.currentHighBet,
      minRaiseTo: this.table.state.minRaiseTo,
      stack: seat.stack,
      bigBlind: hand.bigBlind,
      canRaise: !hand.raiseLocked.has(seat.seatIndex),
      position: this.position(seat.seatIndex),
      playersInHand: this.table.liveContribs().length,
      raisesThisStreet: hand.raisesThisStreet,
      wasPreflopAggressor: hand.preflopAggressor === seat.playerId,
    };
  }

  move(seat: ServerSeatState, meta: PlayerMeta, ctx = this.context(seat, meta)): BotDecision {
    const move = meta.skill ? practiceMove(ctx, meta.skill, this.table.botRng) : decideBotAction(ctx, this.table.botRng);
    return varyMove(move, ctx, meta.profile!, this.table.botRng);
  }

  /** Decide now, act later. Keep one pending move at most. */
  schedule(): void {
    this.clear();
    const hand = this.table.hand;
    const seatIndex = this.table.state.activeSeatIndex;
    if (!hand || hand.phase !== 'betting' || seatIndex === null || this.table.state.isPaused) return;
    const seat = this.table.state.seats[seatIndex];
    const meta = seat ? this.table.players.get(seat.playerId) : undefined;
    if (!seat || !meta?.isBot) return;
    if (meta.comp?.isAfk) return; // a simulated AFK opponent is fast-folded by the shot clock
    const ctx = this.context(seat, meta);
    const profile = meta.profile!;
    const decision = this.move(seat, meta, ctx);
    const remaining = (this.table.state.turnDeadlineTs ?? this.table.now()) - this.table.now();
    const delay = this.table.timings.botThinkMs ?? (seat.isExplicitBot && this.table.publicCasual
      ? between([700, 950], this.table.botRng) : thinkMs(decision, ctx, profile, remaining, this.table.botRng));
    const handId = hand.handId;
    const seq = this.table.state.actionSeq;
    this.timer = setTimeout(() => {
      void this.table.enqueue(() => this.act(handId, seq, seatIndex, decision));
    }, delay);
  }

  private act(handId: string, seq: number, seatIndex: number, decision: BotDecision): void {
    this.timer = null;
    const hand = this.table.hand;
    if (!hand || hand.handId !== handId || hand.phase !== 'betting') return;
    if (this.table.state.actionSeq !== seq || this.table.state.isPaused || this.table.state.activeSeatIndex !== seatIndex) return;
    const seat = this.table.state.seats[seatIndex];
    const meta = seat ? this.table.players.get(seat.playerId) : undefined;
    if (!seat || !meta?.isBot) return;
    // Re-clamp against the live table (a player may have left meanwhile).
    const move = legalizeBotAction(decision, this.context(seat, meta));
    const err = this.table.betting.apply(seatIndex, move.action, move.amount, 'bot');
    if (err) {
      this.table.logger.error('[pokerTable] bot move rejected', err);
      const canCheck = seat.currentBet >= this.table.state.currentHighBet;
      this.table.betting.apply(seatIndex, canCheck ? 'check' : 'fold', undefined, 'bot');
    }
    this.table.view.broadcast();
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
