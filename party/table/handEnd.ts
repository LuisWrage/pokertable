import {
  buildSidePots,
  distributeShowdownPots,
  evaluateHand,
  type PayoutResult,
  type SidePot,
} from '../../src/engine/pokerEngine';
import type { CompletedHandRecord, RakeResult } from '../../src/types/economy';
import type { CardCode, HandLogEntry, LastHandRevealedHand, Street } from '../../src/types/protocol';
import { shouldLeave } from '../botProfile';
import { pruneDelivered, settleHand } from '../persistence/outbox';
import type { PokerTable } from '../pokerTable';
import { guestLeaves } from '../publicCrowd';
import { byWinnerThenSeat } from './model';

/** The end of a hand: showdown or fold-win, pots, payout, log, and clearing the table for the next deal. */
export class HandEnd {
  constructor(private readonly table: PokerTable) {}

  showdown(): void {
    const hand = this.table.hand!;
    hand.phase = 'complete';
    hand.reachedShowdown = true;
    this.table.betting.clearTurnTimer();
    this.table.clock.clear();
    this.table.state.street = 'showdown';
    this.table.state.activeSeatIndex = null;
    this.table.state.turnDeadlineTs = null;

    const scores = new Map<string, number>();
    const handNames = new Map<string, string>();
    for (const c of this.table.liveContribs()) {
      const seat = this.table.state.seats[c.seatIndex]!;
      const evaluated = evaluateHand([...(seat.serverHoleCards ?? []), ...this.table.state.board]);
      scores.set(c.playerId, evaluated.score);
      handNames.set(c.playerId, evaluated.name);
      seat.lastActionLabel = evaluated.name;
      // Tabled at showdown (already face-up after an all-in runout: no second throw).
      if (!(seat.shownCardIndices && seat.shownCardIndices.length === 2)) seat.revealSeq = (seat.revealSeq ?? 0) + 1;
    }
    const potTotal = this.table.committedTotal();
    const rake = this.table.economy.calculateRake({
      potTotal,
      bigBlind: hand.bigBlind,
      sawFlop: hand.sawFlop,
      tierId: this.table.state.config.tierId,
    });
    const pots = this.applyRake(this.computePots(), rake.rakeAmount);
    const seatByPlayer = new Map([...hand.contrib.values()].map((c) => [c.playerId, c.seatIndex]));
    const payouts = distributeShowdownPots(pots, scores, seatByPlayer, hand.dealerSeat, this.table.state.config.maxSeats,
      (potNo, playerId, chips) => hand.awards.push({ potNo, playerId, chips }));
    // Bad beats: every showdown loser whose hand qualifies earns one tomato (checked on server-side cards only).
    const won = new Map<string, number>();
    for (const p of payouts) won.set(p.playerId, (won.get(p.playerId) ?? 0) + p.amount);
    for (const c of this.table.liveContribs()) {
      const seat = this.table.state.seats[c.seatIndex];
      if (!seat || seat.playerId !== c.playerId) continue;
      this.table.emotes.maybeGrantTomato(seat, {
        kind: 'showdown',
        holeCards: seat.serverHoleCards ?? [],
        board: [...this.table.state.board],
        netResult: (won.get(c.playerId) ?? 0) - c.committed,
        potTotal,
        bigBlind: hand.bigBlind,
      });
    }
    this.complete(payouts, rake, handNames, potTotal);
  }

  byFold(): void {
    const hand = this.table.hand!;
    hand.phase = 'complete';
    this.table.betting.clearTurnTimer();
    this.table.clock.clear();
    this.table.state.activeSeatIndex = null;
    this.table.state.turnDeadlineTs = null;
    const winner = this.table.liveContribs()[0];
    const potTotal = this.table.committedTotal();
    const rake = this.table.economy.calculateRake({
      potTotal,
      bigBlind: hand.bigBlind,
      sawFlop: hand.sawFlop,
      tierId: this.table.state.config.tierId,
    });
    const payouts: PayoutResult[] = winner ? [{ playerId: winner.playerId, amount: rake.netPotAfterRake }] : [];
    if (winner && rake.netPotAfterRake > 0) hand.awards.push({ potNo: 0, playerId: winner.playerId, chips: rake.netPotAfterRake });
    this.complete(payouts, rake, new Map(), potTotal);
  }

  private complete(
    payouts: PayoutResult[],
    rake: RakeResult,
    handNames: Map<string, string>,
    potTotal: number
  ): void {
    const hand = this.table.hand!;
    const endedAt = hand.pending?.settledMs ?? this.table.now();
    if (this.table.storage) {
      // Freeze bytes across retries, even for an unknown commit outcome. Publish credits only after success.
      hand.pending ??= this.table.settlement.eventOf(hand, endedAt, rake.rakeAmount);
      try {
        settleHand(this.table.storage, hand.pending, endedAt);
      } catch (err) {
        hand.settlementFailures = (hand.settlementFailures ?? 0) + 1;
        if (hand.settlementFailures >= 3) {
          this.table.logger.error('[settlement] halted after three failures', err);
          this.table.settlement.halt('storage_error');
          return;
        }
        this.table.logger.error('[settlement] retrying frozen hand', err);
        this.table.clock.schedule(3000, () => {
          if (this.table.hand !== hand || !hand.pending) return;
          this.complete(payouts, rake, handNames, potTotal);
          this.table.broadcastState();
        });
        return;
      }
      hand.pending = undefined;
      try { this.table.onSettled?.(); } catch (err) { this.table.logger.error('[outbox] wake failed', err); }
      if (this.table.handCounter % 32 === 0) {
        try { pruneDelivered(this.table.storage, endedAt); } catch (err) { this.table.logger.error('[outbox] prune', err); }
      }
    }
    this.table.emotes.expireStaleTomatoes(hand.handId);

    // The unmatched top was already handed back when betting closed (returnUncalled), so every payout here is a
    // contested pot share. winnerNet: payout minus what the player left in the pots.
    const uncalledReturn = hand.uncalledReturn;
    const winnerNet: Record<string, number> = {};
    const winners: HandLogEntry['winners'] = [];
    for (const p of payouts) {
      if (p.amount <= 0) continue;
      const c = hand.contrib.get(p.playerId);
      const seat = c ? this.table.state.seats[c.seatIndex] : null;
      if (seat && seat.playerId === p.playerId) {
        seat.stack += p.amount;
        if (!hand.reachedShowdown) seat.lastActionLabel = `Gewinnt ${p.amount}`;
      }
      winnerNet[p.playerId] = p.amount - (c?.committed ?? 0);
      winners.push({
        playerId: p.playerId,
        name: hand.names.get(p.playerId) ?? '?',
        amount: p.amount,
        handName: handNames.get(p.playerId),
      });
    }
    winners.sort((a, b) => b.amount - a.amount);

    for (const seat of this.table.state.seats) {
      if (!seat) continue;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
    }
    Object.assign(this.table.state, {
      potTotal: 0,
      sidePots: [],
      currentHighBet: 0,
      minRaiseTo: 0,
      activeSeatIndex: null,
      turnDeadlineTs: null,
    });
    this.table.state.actionSeq += 1;

    const board = [...this.table.state.board];
    const summary = winners.length
      ? winners
          .map((w) => `${w.name} gewinnt ${w.amount}${w.handName ? ` mit ${w.handName}` : ''}`)
          .join(', ') + (hand.reachedShowdown ? '' : ' (ohne Showdown)')
      : 'Hand beendet';

    const actions = hand.actions.map((a) => ({ ...a }));
    // Winner hand cards for the ledger: only what was tabled at the showdown (a fold-win reveals nothing here;
    // Show One / Show Both add cards later in handleShowCards).
    const revealedHoleCards: Record<string, Array<CardCode | null>> = {};
    if (hand.reachedShowdown) {
      for (const w of winners) {
        const c = hand.contrib.get(w.playerId);
        const seat = c ? this.table.state.seats[c.seatIndex] : null;
        if (seat && seat.playerId === w.playerId && seat.serverHoleCards && seat.serverHoleCards.length === 2) {
          revealedHoleCards[w.playerId] = [...seat.serverHoleCards];
        }
      }
    }
    // All hands tabled at the showdown (winners and losers). Folded seats are never part of liveContribs.
    const revealedHands: LastHandRevealedHand[] = [];
    if (hand.reachedShowdown) {
      const winnerIds = new Set(winners.map((w) => w.playerId));
      for (const c of this.table.liveContribs()) {
        const seat = this.table.state.seats[c.seatIndex];
        if (!seat || seat.playerId !== c.playerId || !seat.serverHoleCards || seat.serverHoleCards.length !== 2) continue;
        const label = handNames.get(c.playerId);
        revealedHands.push({
          seatIndex: c.seatIndex,
          playerId: c.playerId,
          playerName: hand.names.get(c.playerId) ?? seat.name,
          cards: [...seat.serverHoleCards],
          isWinner: winnerIds.has(c.playerId),
          ...(label ? { handRankLabel: label } : {}),
        });
      }
      revealedHands.sort(byWinnerThenSeat);
    }
    this.table.state.lastHandLog = {
      handId: hand.handId,
      timestamp: endedAt,
      summary,
      sawFlop: hand.sawFlop,
      rakeCollected: rake.rakeAmount,
      winners,
      winnerNet,
      ...(uncalledReturn ? { uncalledReturn } : {}),
      board,
      ...(Object.keys(revealedHoleCards).length ? { revealedHoleCards } : {}),
      ...(revealedHands.length ? { revealedHands } : {}),
      actions,
    };

    this.table.botSocial.reactToResult(hand, this.table.state.lastHandLog);
    const record: CompletedHandRecord = {
      handId: hand.handId,
      roomCode: this.table.roomCode,
      mode: this.table.state.config.mode,
      tierId: this.table.state.config.tierId,
      startedAt: hand.startedAt,
      endedAt,
      smallBlind: hand.smallBlind,
      bigBlind: hand.bigBlind,
      dealerSeatIndex: hand.dealerSeat,
      playerCount: hand.contrib.size,
      sawFlop: hand.sawFlop,
      reachedShowdown: hand.reachedShowdown,
      board,
      potTotal,
      rakeCollected: rake.rakeAmount,
      actions: actions.map((a) => ({ ...a })),
      ...(uncalledReturn ? { uncalledReturn } : {}),
      winners: winners.map(({ playerId, amount, handName }) => ({ playerId, amount, handName })),
    };
    this.table.economy.onHandCompleted(record).catch((err: unknown) => {
      this.table.logger.error('[pokerTable] onHandCompleted failed', err);
    });

    // Deferred effects that must never touch a live hand.
    for (const meta of this.table.players.values()) {
      meta.autoFoldPending = false;
      const seat = this.table.seatOf(meta);
      if (seat && meta.pendingStackGrant > 0) {
        seat.stack += meta.pendingStackGrant;
        meta.pendingStackGrant = 0;
      }
    }
    this.table.setup.applyPendingBlinds();

    const handId = hand.handId;
    const hold = hand.reachedShowdown ? this.table.timings.showdownHoldMs : this.table.timings.showWindowMs;
    this.table.competitive.updateAfterHand(hand);
    this.table.state.rabbitHuntCards = [];
    // Rabbit hunt is a casual feature only: competitive tables never offer it.
    this.table.state.canDealerRevealRemainingBoard = !this.table.isCompetitive() && this.table.state.board.length < 5;
    this.table.state.showWindowHandId = handId;
    this.schedulePause(handId, hold);
  }

  /** (Re)starts the post-hand window and publishes when it ends (null while the table is paused). */
  schedulePause(handId: string, ms: number): void {
    this.table.clock.schedule(ms, () => this.clearTable(handId));
    this.table.state.nextHandAt = this.table.clock.remainingMs === null && this.table.clock.task ? this.table.clock.task.dueAt : null;
  }

  /** Clears the table after the show/showdown window and deals the next hand if appropriate. */
  private async clearTable(handId: string): Promise<void> {
    if (!this.table.hand || this.table.hand.handId !== handId) return;
    const finished = this.table.hand;
    this.table.botSocial.cancelAll();
    this.table.hand = null;
    // Players who left while all-in / during the runout are vacated now, with their final stack.
    const cashOuts: Array<{ playerId: string; amount: number }> = [];
    for (const meta of [...this.table.players.values()]) {
      if (meta.leavePending && meta.comp && !meta.isBot) {
        cashOuts.push({ playerId: meta.playerId, amount: this.table.competitive.settleExit(meta, meta.comp.exitReason ?? 'leave') });
      } else if (meta.leavePending) {
        const amount = this.table.seating.vacate(meta);
        if (!meta.isBot) cashOuts.push({ playerId: meta.playerId, amount });
      } else if (meta.comp?.pendingKick && this.table.seatOf(meta)) {
        // Grace period ran out during the hand: removed now that the hand is over.
        if (meta.isBot) this.table.bots.retire(meta);
        else cashOuts.push({ playerId: meta.playerId, amount: this.table.competitive.settleExit(meta, 'afk_kick') });
      }
    }
    if (cashOuts.length) this.table.host.ensure();
    for (const seat of this.table.state.seats) {
      if (!seat) continue;
      const meta = this.table.players.get(seat.playerId)!;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.revealSeq = undefined;
      seat.lastActionLabel = undefined;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.status = this.table.idleStatus(seat, meta);
    }
    // Human reservations take precedence. Only seats actually dealt in may finish a session.
    await this.table.chairs.keepPromises();
    let left = 0;
    for (const id of finished.contrib.keys()) {
      const meta = this.table.players.get(id);
      if (!meta?.profile) continue;
      const seat = this.table.seatOf(meta);
      if (!seat) continue;
      const stack = seat.stack + meta.pendingStackGrant;
      if (this.table.isOpenTable()) {
        const leaves = guestLeaves({ hands: meta.profile.hands, handLimit: meta.profile.handLimit, stack,
          startingStack: this.table.state.config.startingStack, rebuys: meta.rebuyCount }, this.table.botRng);
        // Never a whole group at once: whoever else has played long enough gets up after one of the next hands.
        if (leaves && (stack <= 0 || left === 0)) {
          if (stack > 0) left += 1;
          this.table.bots.retire(meta);
        }
        continue;
      }
      // Custom private games can start above 250 BB. Do not churn every seat after one hand.
      if (shouldLeave(meta.profile, this.table.now(), stack, finished.bigBlind, meta.totalBuyIn)) this.table.bots.retire(meta);
    }
    if (this.table.isPublic()) this.table.chairs.releaseAbsent();
    this.table.bots.rebuyBusted();
    this.table.bots.sync();
    Object.assign(this.table.state, {
      street: 'waiting' as Street,
      board: [],
      deck: [],
      potTotal: 0,
      sidePots: [],
      activeSeatIndex: null,
      turnDeadlineTs: null,
      currentHighBet: 0,
      minRaiseTo: 0,
      rabbitHuntCards: [],
      uncalledReturn: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
    });
    if (this.table.autoDeal && !this.table.state.isPaused) this.table.dealing.start();
    this.table.broadcastState();
    for (const c of cashOuts) await this.table.seating.cashOut(c.playerId, c.amount);
  }

  /** Engine side pots + safety: a slice nobody live can win (everyone in it folded) rolls down. */
  computePots(): SidePot[] {
    const pots = buildSidePots([...this.table.hand!.contrib.values()]).map((p) => ({
      amount: p.amount,
      eligiblePlayerIds: [...p.eligiblePlayerIds],
    }));
    const out: SidePot[] = [];
    for (const pot of pots) {
      if (pot.eligiblePlayerIds.length === 0 && out.length > 0) out[out.length - 1].amount += pot.amount;
      else out.push(pot);
    }
    if (out.length > 1 && out[0].eligiblePlayerIds.length === 0) {
      out[1].amount += out[0].amount;
      out.shift();
    }
    return out;
  }

  private applyRake(pots: SidePot[], rakeAmount: number): SidePot[] {
    let rest = rakeAmount;
    for (const pot of pots) {
      if (rest <= 0) break;
      const take = Math.min(rest, pot.amount);
      pot.amount -= take;
      rest -= take;
    }
    return pots;
  }
}
