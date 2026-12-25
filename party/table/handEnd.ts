import {
  distributeShowdownPots,
  evaluateHand,
  potsOf,
  type PayoutResult,
  type SidePot,
} from '../../shared/engine/pokerEngine';
import type { CompletedHandRecord, RakeResult } from '../../shared/types/economy';
import type { CardCode, HandLogEntry, LastHandRevealedHand } from '../../shared/types/protocol';
import { shouldLeave } from '../botProfile';
import { pruneDelivered, settleHand } from '../persistence/outbox';
import { guestLeaves } from '../publicCrowd';
import { byWinnerThenSeat, type HandState } from './model';
import { halfOf } from './runTwice';
import type { Table } from './table';

interface HandResult {
  payouts: PayoutResult[];
  rake: RakeResult;
  /** Names of the hands at the showdown, by player. Empty after a fold-win. */
  handNames: Map<string, string>;
  /** What each winner is told to have won with. */
  wonWith: Map<string, string>;
  twice?: HandLogEntry['twice'];
  /** The pots `hand.awards` refer to by number. */
  pots: SidePot[];
  potTotal: number;
}

/** The end of a hand: showdown or fold-win, pots, payout, log, and clearing the table for the next deal. */
export class HandEnd {
  constructor(private readonly table: Table) {}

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
    const first = hand.twice?.first;
    const award = (potNo: number, playerId: string, chips: number) => {
      const same = hand.awards.find((a) => a.potNo === potNo && a.playerId === playerId);
      if (same) same.chips += chips;
      else hand.awards.push({ potNo, playerId, chips });
    };
    const second = this.share(first ? halfOf(pots, 1) : pots, scores, award);
    const payouts = first ? this.share(halfOf(pots, 0), first.scores, award) : [];
    for (const { playerId, amount } of second) {
      const both = payouts.find((p) => p.playerId === playerId);
      if (both) both.amount += amount;
      else payouts.push({ playerId, amount });
    }
    // Whoever won only the first time won with the hand they had then.
    const wonWith = new Map([...(first?.names ?? []), ...second.map((p) => [p.playerId, handNames.get(p.playerId)!] as const)]);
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
    this.complete({
      payouts, rake, handNames, wonWith, pots, potTotal,
      ...(first ? { twice: { board: first.board, first: this.share(halfOf(pots, 0), first.scores).map((p) => p.playerId), second: second.map((p) => p.playerId) } } : {}),
    });
  }

  /** Who gets what of these pots with these hands. */
  share(pots: SidePot[], scores: Map<string, number>, onShare?: (potNo: number, playerId: string, chips: number) => void): PayoutResult[] {
    const hand = this.table.hand!;
    const seatByPlayer = new Map([...hand.contrib.values()].map((c) => [c.playerId, c.seatIndex]));
    return distributeShowdownPots(pots, scores, seatByPlayer, hand.dealerSeat, this.table.state.config.maxSeats, onShare).filter((p) => p.amount > 0);
  }

  byFold(): void {
    const hand = this.table.hand!;
    this.table.threeCards.close();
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
    const pots = winner ? [{ amount: rake.netPotAfterRake, eligiblePlayerIds: [winner.playerId] }] : [];
    this.complete({ payouts, rake, handNames: new Map(), wonWith: new Map(), pots, potTotal });
  }

  /** Books the hand, pays the winners, writes the log and opens the window in which cards can be shown. */
  private complete(result: HandResult): void {
    const hand = this.table.hand!;
    const endedAt = hand.pending?.settledMs ?? this.table.now();
    if (!this.book(hand, result, endedAt)) return;
    this.table.emotes.expireStaleTomatoes(hand.handId);
    const log = this.payOut(hand, result, endedAt);
    this.table.state.lastHandLog = log;
    this.table.botSocial.reactToResult(hand, log);
    this.report(hand, result, log);
    this.table.challenges.afterHand(hand, log, result.pots);
    this.table.keptHands.add(hand, log);
    this.table.rivals.afterHand(hand, log);
    this.table.evening.afterHand(hand, log);
    this.applyPostponed();
    this.table.tournament.afterHand(hand);
    this.table.competitive.updateAfterHand(hand);
    this.table.state.rabbitHuntCards = [];
    // Rabbit hunt is a casual feature only: competitive tables never offer it.
    this.table.state.canDealerRevealRemainingBoard = !this.table.isCompetitive() && this.table.state.board.length < 5;
    this.table.state.showWindowHandId = hand.handId;
    this.schedulePause(hand.handId, hand.reachedShowdown ? this.table.timings.showdownHoldMs : this.table.timings.showWindowMs);
  }

  /** Durable before anybody gets a chip. False: not booked; a retry is scheduled or the table is halted. */
  private book(hand: HandState, result: HandResult, endedAt: number): boolean {
    const { storage, logger } = this.table;
    if (!storage) return true;
    // Freeze bytes across retries, even for an unknown commit outcome. Publish credits only after success.
    hand.pending ??= this.table.settlement.eventOf(hand, endedAt, result.rake.rakeAmount);
    try {
      settleHand(storage, hand.pending, endedAt);
    } catch (err) {
      hand.settlementFailures = (hand.settlementFailures ?? 0) + 1;
      if (hand.settlementFailures >= 3) {
        logger.error('[settlement] halted after three failures', err);
        this.table.settlement.halt('storage_error');
        return false;
      }
      logger.error('[settlement] retrying frozen hand', err);
      this.table.clock.schedule(3000, () => {
        if (this.table.hand !== hand || !hand.pending) return;
        this.complete(result);
        this.table.view.broadcast();
      });
      return false;
    }
    hand.pending = undefined;
    try { this.table.onSettled?.(); } catch (err) { logger.error('[outbox] wake failed', err); }
    if (this.table.handCounter % 32 === 0) {
      try { pruneDelivered(storage, endedAt); } catch (err) { logger.error('[outbox] prune', err); }
    }
    return true;
  }

  /** Chips to the winners, bets off the table, and what the hand looks like in the log. */
  private payOut(hand: HandState, { payouts, rake, handNames, wonWith, twice }: HandResult, endedAt: number): HandLogEntry {
    const { state } = this.table;
    // The unmatched top was already handed back when betting closed (returnUncalled), so every payout here is a
    // contested pot share. winnerNet: payout minus what the player left in the pots.
    const winnerNet: Record<string, number> = {};
    const winners: HandLogEntry['winners'] = [];
    for (const p of payouts) {
      if (p.amount <= 0) continue;
      const c = hand.contrib.get(p.playerId);
      const seat = c ? state.seats[c.seatIndex] : null;
      if (seat && seat.playerId === p.playerId) {
        seat.stack += p.amount;
        if (!hand.reachedShowdown) seat.lastActionLabel = `Gewinnt ${p.amount}`;
      }
      winnerNet[p.playerId] = p.amount - (c?.committed ?? 0);
      winners.push({
        playerId: p.playerId,
        name: hand.names.get(p.playerId) ?? '?',
        amount: p.amount,
        handName: wonWith.get(p.playerId),
      });
    }
    winners.sort((a, b) => b.amount - a.amount);

    for (const seat of state.seats) {
      if (!seat) continue;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
    }
    Object.assign(state, {
      potTotal: 0,
      sidePots: [],
      currentHighBet: 0,
      minRaiseTo: 0,
      activeSeatIndex: null,
      turnDeadlineTs: null,
    });
    state.actionSeq += 1;

    const summary = winners.length
      ? winners
          .map((w) => `${w.name} gewinnt ${w.amount}${w.handName ? ` mit ${w.handName}` : ''}`)
          .join(', ') + (hand.reachedShowdown ? '' : ' (ohne Showdown)')
      : 'Hand beendet';
    return {
      handId: hand.handId,
      timestamp: endedAt,
      summary,
      sawFlop: hand.sawFlop,
      rakeCollected: rake.rakeAmount,
      winners,
      winnerNet,
      ...(hand.uncalledReturn ? { uncalledReturn: hand.uncalledReturn } : {}),
      board: [...state.board],
      ...(twice ? { twice } : {}),
      ...this.tabledHands(hand, handNames, winners.map((w) => w.playerId)),
      actions: hand.actions.map((a) => ({ ...a })),
    };
  }

  /**
   * Only what was tabled at the showdown, winners and losers. A fold-win reveals nothing; cards shown afterwards are
   * added by `Reveal`. Folded seats are never part of liveContribs.
   */
  private tabledHands(hand: HandState, handNames: Map<string, string>, winnerIds: string[]): Pick<HandLogEntry, 'revealedHoleCards' | 'revealedHands'> {
    if (!hand.reachedShowdown) return {};
    const cardsOf = (playerId: string, seatIndex: number | undefined): CardCode[] | null => {
      const seat = seatIndex === undefined ? null : this.table.state.seats[seatIndex];
      return seat && seat.playerId === playerId && seat.serverHoleCards?.length === 2 ? [...seat.serverHoleCards] : null;
    };
    const revealedHoleCards: Record<string, Array<CardCode | null>> = {};
    for (const id of winnerIds) {
      const cards = cardsOf(id, hand.contrib.get(id)?.seatIndex);
      if (cards) revealedHoleCards[id] = cards;
    }
    const revealedHands: LastHandRevealedHand[] = [];
    for (const c of this.table.liveContribs()) {
      const cards = cardsOf(c.playerId, c.seatIndex);
      if (!cards) continue;
      const label = handNames.get(c.playerId);
      revealedHands.push({
        seatIndex: c.seatIndex,
        playerId: c.playerId,
        playerName: hand.names.get(c.playerId) ?? this.table.state.seats[c.seatIndex]!.name,
        cards,
        isWinner: winnerIds.includes(c.playerId),
        ...(label ? { handRankLabel: label } : {}),
      });
    }
    revealedHands.sort(byWinnerThenSeat);
    return {
      ...(Object.keys(revealedHoleCards).length ? { revealedHoleCards } : {}),
      ...(revealedHands.length ? { revealedHands } : {}),
    };
  }

  /** The finished hand for the economy adapter: no hidden card is in it. */
  private report(hand: HandState, { rake, potTotal }: HandResult, log: HandLogEntry): void {
    const { config } = this.table.state;
    const record: CompletedHandRecord = {
      handId: hand.handId,
      roomCode: this.table.roomCode,
      mode: config.mode,
      tierId: config.tierId,
      startedAt: hand.startedAt,
      endedAt: log.timestamp,
      smallBlind: hand.smallBlind,
      bigBlind: hand.bigBlind,
      dealerSeatIndex: hand.dealerSeat,
      playerCount: hand.contrib.size,
      sawFlop: hand.sawFlop,
      reachedShowdown: hand.reachedShowdown,
      board: log.board,
      potTotal,
      rakeCollected: rake.rakeAmount,
      actions: hand.actions.map((a) => ({ ...a })),
      ...(hand.uncalledReturn ? { uncalledReturn: hand.uncalledReturn } : {}),
      winners: log.winners.map(({ playerId, amount, handName }) => ({ playerId, amount, handName })),
    };
    this.table.economy.onHandCompleted(record).catch((err: unknown) => {
      this.table.logger.error('[table] onHandCompleted failed', err);
    });
  }

  /** Rebuys and new blinds wait for the end of the hand they were asked for in. */
  private applyPostponed(): void {
    for (const meta of this.table.players.values()) {
      meta.autoFoldPending = false;
      const seat = this.table.seatOf(meta);
      if (seat && meta.pendingStackGrant > 0) {
        seat.stack += meta.pendingStackGrant;
        meta.pendingStackGrant = 0;
      }
    }
    this.table.setup.applyPendingBlinds();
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
    const cashOuts = this.vacateLeavers();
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
    this.retireBots(finished);
    if (this.table.isPublic()) this.table.chairs.releaseAbsent();
    else this.table.companions.afterHand();
    this.table.bots.rebuyBusted();
    this.table.bots.sync();
    Object.assign(this.table.state, {
      street: 'waiting',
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
      twiceOffer: null,
      twice: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
    });
    if (this.table.autoDeal && !this.table.state.isPaused) this.table.dealing.start();
    this.table.view.broadcast();
    for (const c of cashOuts) await this.table.seating.cashOut(c.playerId, c.amount);
  }

  /** Players who left while all-in or during the runout get up now, with their final stack. */
  private vacateLeavers(): Array<{ playerId: string; amount: number }> {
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
    return cashOuts;
  }

  /** Bots who played this hand and have had enough. */
  private retireBots(finished: HandState): void {
    if (this.table.tournament.hasBegun()) return;
    let left = 0;
    for (const id of finished.contrib.keys()) {
      const meta = this.table.players.get(id);
      if (!meta?.profile || (meta.companion && !this.table.isPublic())) continue;
      const seat = this.table.seatOf(meta);
      if (!seat) continue;
      if (meta.companion) {
        // Here for the people they came with: neither a big win nor an empty stack sends a friend home.
        if (meta.profile.hands >= meta.profile.handLimit) this.table.bots.retire(meta);
        continue;
      }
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
  }

  computePots(): SidePot[] {
    return potsOf([...this.table.hand!.contrib.values()]);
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
