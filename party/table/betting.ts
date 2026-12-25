import { TIME_RESERVE_SEC } from '../../shared/config/timeReserve';
import { fmtInt } from '../../shared/utils/format';
import { evaluateRaiseLegality, isActionIdempotentValid, type ServerSeatState } from '../../shared/engine/pokerEngine';
import type { ClientMessage, PlayerActionType } from '../../shared/types/protocol';
import type { ActionError, ActionSource, BettingStreet, PlayerMeta } from './model';
import type { Table } from './table';

/** Betting rounds: whose turn it is, which action is legal, when the round is over. */
export class Betting {
  private turnTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: Table) {}

  commitChips(seat: ServerSeatState, pay: number): void {
    if (pay <= 0) return;
    seat.stack -= pay;
    seat.currentBet += pay;
    seat.totalCommitted += pay;
    const c = this.table.hand!.contrib.get(seat.playerId)!;
    c.committed += pay;
  }

  /** After any action: end the hand, end the round, or hand the turn to the next player. */
  continue(fromSeat: number, inclusive: boolean): void {
    if (this.table.liveContribs().length <= 1) {
      this.table.handEnd.byFold();
      return;
    }
    if (this.isRoundComplete()) {
      this.endRound();
      return;
    }
    const next = this.nextToAct(fromSeat, inclusive);
    if (next === null) {
      this.endRound();
      return;
    }
    this.setTurn(next);
  }

  private nextToAct(fromSeat: number, inclusive: boolean): number | null {
    const toAct = this.table.hand!.toAct;
    const start = inclusive ? fromSeat : (fromSeat + 1) % this.table.state.config.maxSeats;
    for (const i of this.table.clockwiseFrom(start)) if (toAct.has(i)) return i;
    return null;
  }

  private isRoundComplete(): boolean {
    const hand = this.table.hand!;
    const able = this.ableSeatIndices();
    for (const i of [...hand.toAct]) if (!able.includes(i)) hand.toAct.delete(i);
    if (hand.toAct.size === 0) return true;
    if (able.length === 1) {
      // Lone player with chips behind vs. all-ins: nothing to decide once every opponent's chips are matched. The
      // chips count, not the bet to call: a big blind that is all-in for less asks nobody for the full blind.
      const own = this.table.state.seats[able[0]]!.playerId;
      const contribs = [...hand.contrib.values()];
      const committed = contribs.find((c) => c.playerId === own)!.committed;
      if (contribs.every((c) => c.playerId === own || c.committed <= committed)) return true;
    }
    return false;
  }

  private setTurn(seatIndex: number): void {
    this.clearTurnTimer();
    this.table.state.activeSeatIndex = seatIndex;
    this.table.state.actionSeq += 1;
    this.table.state.turnDeadlineTs = null;
    this.table.state.raiseAllowed = !this.table.hand!.raiseLocked.has(seatIndex) && this.ableSeatIndices().some((i) => i !== seatIndex);
    const seat = this.table.state.seats[seatIndex]!;
    const meta = this.table.players.get(seat.playerId);
    if (meta?.comp) meta.comp.hadTurnThisHand = true;
    if (meta?.autoFoldPending) {
      this.apply(seatIndex, 'fold', undefined, 'auto');
      return;
    }
    this.table.state.turnTotalSec = undefined;
    if (!this.table.state.isPaused) this.startTurnTimer();
  }

  startTurnTimer(): void {
    this.clearTurnTimer();
    const active = this.table.state.activeSeatIndex !== null ? this.table.state.seats[this.table.state.activeSeatIndex] : null;
    const afk = Boolean(active && this.table.players.get(active.playerId)?.comp?.isAfk);
    // Competitive: an AFK seat no longer blocks the table — fast check / fold instead of the full shot clock.
    const absent = Boolean(active && this.table.tournament.isAbsent(this.table.players.get(active.playerId)));
    const ms = afk ? this.table.timings.afkFastFoldMs : absent ? this.table.timings.tournamentAbsentMs : (this.table.state.turnTotalSec ?? this.table.state.config.turnTimerSec) * 1000;
    this.table.state.turnDeadlineTs = null;
    if (active && this.table.thinksWithoutClock(this.table.players.get(active.playerId))) return;
    this.table.state.turnDeadlineTs = this.table.now() + ms;
    const handId = this.table.state.handId;
    const seq = this.table.state.actionSeq;
    this.turnTimer = setTimeout(() => {
      void this.table.enqueue(() => this.onTurnTimeout(handId, seq));
    }, ms);
    this.table.botTurns.schedule();
  }

  /** The one time reserve of a visit: what is left of this turn and half a minute more. */
  handleMoreTime(meta: PlayerMeta, handId: string): void {
    const { hand, state } = this.table;
    const seat = this.table.seatOf(meta);
    if (hand?.phase !== 'betting' || hand.handId !== handId || !seat || seat.reserveUsed || state.isPaused) return;
    if (state.activeSeatIndex !== seat.seatIndex || state.turnDeadlineTs === null) return; // too late, or no clock runs
    seat.reserveUsed = true;
    state.turnTotalSec = Math.max(0, Math.ceil((state.turnDeadlineTs - this.table.now()) / 1000)) + TIME_RESERVE_SEC;
    this.startTurnTimer();
  }

  /** Intro round: a person came, went or lost the connection. Whoever is on turn gets the clock that now applies. */
  reviewIntroClock(): void {
    const { state, hand, intro } = this.table;
    if (!intro || hand?.phase !== 'betting' || state.activeSeatIndex === null || state.isPaused) return;
    const active = state.seats[state.activeSeatIndex];
    const free = this.table.thinksWithoutClock(active ? this.table.players.get(active.playerId) : undefined);
    if (free === (state.turnDeadlineTs !== null)) this.startTurnTimer();
  }

  private onTurnTimeout(handId: string, seq: number): void {
    this.turnTimer = null;
    const hand = this.table.hand;
    if (!hand || hand.handId !== handId || hand.phase !== 'betting') return;
    if (this.table.state.actionSeq !== seq || this.table.state.isPaused) return;
    const seatIndex = this.table.state.activeSeatIndex;
    if (seatIndex === null) return;
    const seat = this.table.state.seats[seatIndex]!;
    const canCheck = seat.currentBet >= this.table.state.currentHighBet;
    this.apply(seatIndex, canCheck ? 'check' : 'fold', undefined, 'timeout');
    // Competitive: an AFK seat whose kick is due leaves as soon as it is out of the pot.
    const meta = this.table.players.get(seat.playerId);
    if (meta?.comp?.pendingKick && this.table.seatOf(meta) && !this.table.isLive(seat)) void this.table.competitive.executeAfkKick(meta);
    this.table.view.broadcast();
  }

  handleAction(connId: string, meta: PlayerMeta, msg: Extract<ClientMessage, { type: 'game:action' }>): void {
    const hand = this.table.hand;
    if (!hand || hand.phase !== 'betting') {
      this.table.sendError(connId, 'NO_ACTIVE_HAND', 'Gerade ist keine Aktion möglich.');
      return;
    }
    // Idempotency guard: drops double clicks, retries and stale UI actions.
    if (!isActionIdempotentValid(this.table.state.handId, this.table.state.actionSeq, msg.handId, msg.actionSeq)) {
      this.table.sendError(connId, 'STALE_ACTION', 'Diese Aktion kam zu spät oder doppelt und zählt nicht.');
      return;
    }
    if (this.table.state.isPaused) {
      this.table.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    if (meta.seatIndex === null || meta.seatIndex !== this.table.state.activeSeatIndex) {
      this.table.sendError(connId, 'NOT_YOUR_TURN', 'Du bist nicht am Zug.');
      return;
    }
    const err = this.apply(meta.seatIndex, msg.action, msg.amount, 'player');
    if (err) this.table.sendError(connId, err.code, err.message);
  }

  /** Validates and applies one action of the active seat. Returns an error instead of throwing. */
  apply(
    seatIndex: number,
    action: PlayerActionType,
    amount: number | undefined,
    source: ActionSource
  ): ActionError | null {
    const hand = this.table.hand!;
    const seat = this.table.state.seats[seatIndex]!;
    const contrib = hand.contrib.get(seat.playerId)!;
    const highBet = this.table.state.currentHighBet;
    const toCall = Math.max(0, highBet - seat.currentBet);
    const maxTotal = seat.currentBet + seat.stack;
    const potBefore = this.table.committedTotal();

    let pay = 0;
    let recorded: PlayerActionType = action;
    let label = '';

    switch (action) {
      case 'fold':
        label = 'Fold';
        break;
      case 'check':
        if (toCall > 0) return { code: 'CANNOT_CHECK', message: `Check geht nicht, es sind ${fmtInt(toCall)} zu callen.` };
        label = 'Check';
        break;
      case 'call':
        if (toCall <= 0) return { code: 'NOTHING_TO_CALL', message: 'Es gibt nichts zu callen. Du kannst checken.' };
        pay = Math.min(toCall, seat.stack);
        recorded = pay === seat.stack ? 'allin' : 'call';
        label = recorded === 'allin' ? `All-In ${pay}` : `Call ${pay}`;
        break;
      case 'bet':
      case 'raise':
      case 'allin': {
        if (action === 'bet' && highBet > 0) return { code: 'INVALID_ACTION', message: 'Es gibt schon einen Einsatz. Du kannst erhöhen.' };
        if (action === 'raise' && highBet === 0) return { code: 'INVALID_ACTION', message: 'Es gibt noch keinen Einsatz. Du kannst selbst setzen.' };
        if (seat.stack <= 0) return { code: 'INVALID_ACTION', message: 'Keine Chips mehr.' };
        let target: number;
        if (action === 'allin') {
          target = maxTotal;
        } else {
          if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0) {
            return { code: 'INVALID_AMOUNT', message: 'Ungültiger Betrag.' };
          }
          target = Math.min(amount, maxTotal); // "raise to" semantics, capped at all-in
        }
        const isAllIn = target === maxTotal;
        if (target <= highBet) {
          if (!isAllIn) {
            return { code: 'RAISE_TOO_SMALL', message: `Du musst mindestens auf ${fmtInt(this.table.state.minRaiseTo)} erhöhen.` };
          }
          // All-in for no more than the call amount = calling all-in.
          pay = seat.stack;
          recorded = 'allin';
          label = `All-In ${pay}`;
          break;
        }
        if (hand.raiseLocked.has(seatIndex)) {
          return {
            code: 'RAISE_NOT_ALLOWED',
            message: 'Das All-In davor war zu klein für eine neue Erhöhung. Du kannst nur callen oder folden.',
          };
        }
        const legality = evaluateRaiseLegality({
          currentHighBet: highBet,
          lastFullRaiseSize: hand.lastFullRaiseSize,
          bigBlind: hand.bigBlind,
          newTotalBet: target,
          isAllIn,
        });
        if (!legality.isValid) {
          return { code: 'RAISE_TOO_SMALL', message: `Du musst mindestens auf ${fmtInt(this.table.state.minRaiseTo)} erhöhen.` };
        }
        pay = target - seat.currentBet;
        recorded = isAllIn ? 'allin' : action;
        const others = this.ableSeatIndices().filter((i) => i !== seatIndex);
        if (legality.reopensAction) {
          hand.toAct = new Set(others);
          hand.raiseLocked.clear();
          hand.lastFullRaiseSize = legality.nextLastFullRaiseSize;
        } else {
          // Short all-in: everyone must respond, but players who already acted may not re-raise.
          for (const o of others) {
            if (!hand.toAct.has(o)) {
              hand.raiseLocked.add(o);
              hand.toAct.add(o);
            }
          }
        }
        this.table.state.currentHighBet = target;
        this.table.state.minRaiseTo = legality.nextMinRaiseTo;
        hand.raisesThisStreet += 1;
        if (this.table.state.street === 'preflop') hand.preflopAggressor = seat.playerId;
        label = isAllIn ? `All-In ${target}` : `${action === 'bet' ? 'Bet' : 'Raise'} ${target}`;
        break;
      }
    }

    this.commitChips(seat, pay);
    if (action === 'fold') {
      seat.status = 'folded';
      contrib.folded = true;
    } else if (seat.stack === 0) {
      seat.status = 'allin';
    }
    hand.toAct.delete(seatIndex);
    hand.raiseLocked.delete(seatIndex);
    seat.lastActionLabel = source === 'timeout' ? `${label} (Zeit)` : label;
    this.record(seat, recorded, pay, potBefore);
    if (source === 'timeout') hand.timedOut.add(seat.playerId);
    const actorMeta = this.table.players.get(seat.playerId);
    if (actorMeta?.comp) {
      if (source === 'player') {
        actorMeta.comp.actedThisHand = true;
        this.table.competitive.clearAfk(actorMeta); // any real action button: present again, running kick vote cancelled
      } else if (source === 'timeout') {
        actorMeta.comp.hadTimeoutThisHand = true;
      } else if (source === 'bot') {
        actorMeta.comp.actedThisHand = true;
      }
    }
    if (action === 'fold' && (source === 'player' || source === 'bot')) {
      this.table.emotes.maybeGrantTomato(seat, { kind: 'fold', holeCards: seat.serverHoleCards ?? [], board: [...this.table.state.board] });
    }
    this.table.state.potTotal = this.table.committedTotal();

    this.clearTurnTimer();
    this.table.state.turnDeadlineTs = null;
    this.continue(seatIndex, false);
    return null;
  }

  private record(seat: ServerSeatState, action: PlayerActionType, amount: number, potBefore: number): void {
    const hand = this.table.hand!;
    hand.actions.push({
      seq: hand.actions.length + 1,
      street: this.table.state.street as BettingStreet,
      seatIndex: seat.seatIndex,
      playerId: seat.playerId,
      action,
      amount,
      potBefore,
      isAllIn: action !== 'fold' && seat.stack === 0 && amount > 0,
      ts: this.table.now(),
    });
  }

  /** Fold a player who leaves / is kicked, regardless of whose turn it is. */
  foldOutOfTurn(seatIndex: number, source: ActionSource): void {
    const hand = this.table.hand;
    if (!hand || hand.phase === 'complete') return;
    const seat = this.table.state.seats[seatIndex];
    if (!seat) return;
    const contrib = hand.contrib.get(seat.playerId);
    if (!contrib || contrib.folded) return;

    if (hand.phase === 'betting' && this.table.state.activeSeatIndex === seatIndex) {
      this.apply(seatIndex, 'fold', undefined, source);
      return;
    }
    const potBefore = this.table.committedTotal();
    seat.status = 'folded';
    seat.lastActionLabel = 'Fold';
    contrib.folded = true;
    hand.toAct.delete(seatIndex);
    hand.raiseLocked.delete(seatIndex);
    this.record(seat, 'fold', 0, potBefore);

    if (this.table.liveContribs().length <= 1) {
      this.table.handEnd.byFold();
    } else if (hand.phase === 'discard') {
      this.table.threeCards.review();
    } else if (hand.phase === 'betting' && this.isRoundComplete()) {
      this.endRound();
    }
  }

  /**
   * Betting is over for the hand and one live contribution stands above all others (an all-in that was not
   * fully called): that unmatched top goes straight back to its owner, as at a real table. It never enters a
   * pot, is never raked and is never a win. Folded contributions count for the level, so dead money in a real
   * side pot stays a prize. Runs once per hand; a second call finds the top already matched.
   */
  private returnUncalled(): void {
    const hand = this.table.hand!;
    const [high, second] = [...hand.contrib.values()].sort((a, b) => b.committed - a.committed);
    if (!high || !second || high.folded || hand.uncalledReturn) return;
    const excess = high.committed - second.committed;
    if (excess <= 0) return;
    high.committed -= excess;
    const seat = this.table.state.seats[high.seatIndex];
    if (seat && seat.playerId === high.playerId) {
      seat.stack += excess;
      seat.totalCommitted = Math.max(0, seat.totalCommitted - excess);
    }
    hand.uncalledReturn = { playerId: high.playerId, amount: excess };
    this.table.state.uncalledReturn = { handId: hand.handId, playerId: high.playerId, seatIndex: high.seatIndex, amount: excess };
    this.table.state.potTotal = this.table.committedTotal();
  }

  private endRound(): void {
    const hand = this.table.hand!;
    this.clearTurnTimer();
    for (const seat of this.table.state.seats) {
      if (!seat || !hand.contrib.has(seat.playerId)) continue;
      seat.currentBet = 0;
      if (seat.status === 'active') seat.lastActionLabel = undefined;
    }
    // Only possible when nobody can bet any more (river close or runout); see returnUncalled.
    if (this.table.state.street === 'river' || this.ableSeatIndices().length <= 1) this.returnUncalled();
    this.table.state.sidePots = this.table.handEnd.computePots();
    this.table.state.currentHighBet = 0;
    this.table.state.minRaiseTo = hand.bigBlind;
    this.table.state.activeSeatIndex = null;
    this.table.state.turnDeadlineTs = null;
    hand.lastFullRaiseSize = hand.bigBlind;
    hand.raiseLocked.clear();
    hand.toAct.clear();
    hand.raisesThisStreet = 0;

    if (this.table.state.street === 'river') {
      this.table.handEnd.showdown();
      return;
    }
    const able = this.ableSeatIndices();
    if (able.length <= 1) {
      this.table.dealing.startRunout();
      return;
    }
    this.table.dealing.dealNextStreet();
    hand.toAct = new Set(able);
    this.continue((hand.dealerSeat + 1) % this.table.state.config.maxSeats, true);
  }

  /** Live players who can still put chips in (not all-in). */
  ableSeatIndices(): number[] {
    const out: number[] = [];
    for (const c of this.table.liveContribs()) {
      const seat = this.table.state.seats[c.seatIndex];
      if (seat && seat.playerId === c.playerId && seat.status === 'active' && seat.stack > 0) out.push(c.seatIndex);
    }
    return out.sort((a, b) => a - b);
  }

  clearTurnTimer(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.table.botTurns.clear();
  }
}
