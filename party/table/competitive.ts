import {
  AFK_TIMEOUT_HANDS,
  calculateSessionRpDelta,
  evaluateEarlyLeavePenalty,
  hasKickMajority,
  kickVotesNeeded,
  nextTimeoutHands,
} from '../../shared/competitive/competitiveEngine';
import { rpRates, type RpRates } from '../../shared/competitive/tiers';
import type { ServerSeatState } from '../../shared/engine/pokerEngine';
import type { CompetitiveSessionSettlement } from '../../shared/types/protocol';
import { randomHex } from '../roomConfig';
import type { CompetitiveTrack, HandState, PlayerMeta } from './model';
import type { Table } from './table';

/** Competitive tables: hands that count, absent players and the vote about them, settling a session. */
export class CompetitiveSessions {
  constructor(private readonly table: Table) {}

  newTrack(buyIn: number, strikesInLast24h: number, currentRp: number): CompetitiveTrack {
    return {
      buyInTotal: buyIn,
      bestNetChips: 0,
      activeHands: 0,
      consecutiveTimeoutHands: 0,
      isAfk: false,
      kickVotes: new Set(),
      graceDeadlineAt: null,
      pendingKick: false,
      actedThisHand: false,
      hadTurnThisHand: false,
      hadTimeoutThisHand: false,
      strikesInLast24h,
      currentRp,
      challengeRp: 0,
      exitReason: null,
      graceTimer: null,
      disconnectTimer: null,
      voteTimers: [],
    };
  }

  /** By the RP the session began with: what challenges bring meanwhile changes nothing. */
  private ratesOf(c: CompetitiveTrack): RpRates {
    return rpRates(this.table.competitiveTier()!, c.currentRp - c.challengeRp);
  }

  clearTimers(meta: PlayerMeta): void {
    const c = meta.comp;
    if (!c) return;
    if (c.graceTimer) clearTimeout(c.graceTimer);
    if (c.disconnectTimer) clearTimeout(c.disconnectTimer);
    for (const t of c.voteTimers) clearTimeout(t);
    c.graceTimer = null;
    c.disconnectTimer = null;
    c.voteTimers = [];
  }

  /** Players who count for kick majorities and the "< 3 active players" exception: seated, present, not AFK. */
  private activeNonAfkPlayerIds(exceptPlayerId: string | null = null): string[] {
    const out: string[] = [];
    for (const seat of this.table.state.seats) {
      if (!seat || seat.playerId === exceptPlayerId) continue;
      const meta = this.table.players.get(seat.playerId);
      if (!meta || meta.comp?.isAfk || meta.sitOutRequested || meta.leavePending) continue;
      if (!meta.isBot && meta.connIds.size === 0) continue;
      out.push(seat.playerId);
    }
    return out;
  }

  publicState(meta: PlayerMeta, currentStack: number): NonNullable<ServerSeatState['competitive']> {
    const c = meta.comp!;
    const tier = this.table.competitiveTier()!;
    const required = tier.requiredActiveHands;
    const rates = this.ratesOf(c);
    const eligibleVoters = this.activeNonAfkPlayerIds(meta.playerId).length;
    return {
      sessionBuyInTotal: c.buyInTotal,
      sessionBestNetChips: c.bestNetChips,
      activeHandsPlayed: c.activeHands,
      requiredActiveHands: required,
      commitmentFulfilled: c.activeHands >= required,
      rpRates: rates,
      escrowRp: meta.isBot ? 0 : calculateSessionRpDelta(currentStack - c.buyInTotal, tier.bigBlind, rates, c.bestNetChips),
      consecutiveTimeoutHands: c.consecutiveTimeoutHands,
      isAfk: c.isAfk,
      canVoteKick: c.isAfk && !c.pendingKick,
      kickVotes: [...c.kickVotes],
      kickVotesNeeded: kickVotesNeeded(eligibleVoters),
      afkGraceDeadlineAt: c.graceDeadlineAt,
      pendingAfkKick: c.pendingKick,
    };
  }

  /** End of a hand: best session result, active-hand counter (own decisions only) and AFK streak of every dealt-in seat. */
  updateAfterHand(hand: HandState): void {
    if (!this.table.isCompetitive()) return;
    for (const contrib of hand.contrib.values()) {
      const meta = this.table.players.get(contrib.playerId);
      const c = meta?.comp;
      if (!meta || !c) continue;
      const seat = this.table.seatOf(meta);
      if (seat) c.bestNetChips = Math.max(c.bestNetChips, seat.stack - c.buyInTotal);
      if (!meta.isBot) {
        // A hand counts when the player decided themselves — or the hand never reached them (walk) while present.
        // Any shot-clock timeout in the hand makes it a non-counting hand.
        const counted = !c.hadTimeoutThisHand && !c.isAfk && (c.actedThisHand || !c.hadTurnThisHand);
        if (counted) c.activeHands += 1;
      }
      if (meta.isBot && c.isAfk) continue; // simulated AFK opponents stay AFK (test helper)
      if (!c.hadTurnThisHand) continue; // a hand that never reached the seat neither extends nor resets the streak
      c.consecutiveTimeoutHands = nextTimeoutHands(c.consecutiveTimeoutHands, c.hadTimeoutThisHand);
      if (c.consecutiveTimeoutHands >= AFK_TIMEOUT_HANDS && !c.isAfk) this.markAfk(meta);
    }
  }

  markAfk(meta: PlayerMeta): void {
    const c = meta.comp!;
    c.consecutiveTimeoutHands = Math.max(c.consecutiveTimeoutHands, AFK_TIMEOUT_HANDS);
    c.isAfk = true;
    // Already on the clock: switch to the fast fold right away.
    const seat = this.table.seatOf(meta);
    if (seat && this.table.hand?.phase === 'betting' && this.table.state.activeSeatIndex === seat.seatIndex && !this.table.state.isPaused) {
      this.table.betting.startTurnTimer();
    }
  }

  /** "Ich bin da" or any real action: AFK state, kick vote and grace period are cleared. */
  clearAfk(meta: PlayerMeta): void {
    const c = meta.comp;
    if (!c) return;
    c.consecutiveTimeoutHands = 0;
    c.isAfk = false;
    c.kickVotes.clear();
    c.graceDeadlineAt = null;
    c.pendingKick = false;
    if (c.graceTimer) clearTimeout(c.graceTimer);
    c.graceTimer = null;
    for (const t of c.voteTimers) clearTimeout(t);
    c.voteTimers = [];
  }

  handleConfirmPresence(meta: PlayerMeta): void {
    if (!meta.comp) return;
    const wasAfk = meta.comp.isAfk;
    this.clearAfk(meta);
    const seat = this.table.seatOf(meta);
    // Back on the clock with the full shot clock if it is the player's turn right now.
    if (wasAfk && seat && this.table.hand?.phase === 'betting' && this.table.state.activeSeatIndex === seat.seatIndex && !this.table.state.isPaused) {
      this.table.betting.startTurnTimer();
    }
  }

  handleVoteKick(connId: string, voter: PlayerMeta, targetSeatIndex: number): void {
    const target = targetSeatIndex >= 0 && targetSeatIndex < this.table.state.seats.length ? this.table.state.seats[targetSeatIndex] : null;
    const targetMeta = target ? this.table.players.get(target.playerId) : undefined;
    if (!target || !targetMeta?.comp || targetMeta === voter) {
      this.table.sendError(connId, 'BAD_KICK_TARGET', 'Diesen Platz kannst du nicht melden.');
      return;
    }
    if (!targetMeta.comp.isAfk) {
      this.table.sendError(connId, 'NOT_AFK', 'Nur abwesende Spieler können entfernt werden.');
      return;
    }
    if (voter.comp?.isAfk) {
      this.table.sendError(connId, 'VOTER_AFK', 'Bestätige zuerst, dass du da bist.');
      return;
    }
    if (targetMeta.comp.pendingKick || targetMeta.comp.kickVotes.has(voter.playerId)) return;
    this.addKickVote(targetMeta, voter.playerId);
    // Test phase: the simulated opponents follow a human's vote after a realistic pause.
    if (!voter.isBot) this.scheduleSimVotes(targetMeta);
  }

  private scheduleSimVotes(targetMeta: PlayerMeta): void {
    const c = targetMeta.comp!;
    const targetId = targetMeta.playerId;
    for (const pid of this.activeNonAfkPlayerIds(targetId)) {
      const sim = this.table.players.get(pid);
      if (!sim?.isSimulatedOpponent || c.kickVotes.has(pid)) continue;
      const span = Math.max(0, this.table.timings.simVoteMaxMs - this.table.timings.simVoteMinMs);
      const delay = this.table.timings.simVoteMinMs + Math.floor(this.table.botRng() * (span + 1));
      const t = setTimeout(() => {
        void this.table.enqueue(() => {
          const tm = this.table.players.get(targetId);
          const voter = this.table.players.get(pid);
          if (!tm?.comp?.isAfk || tm.comp.pendingKick || !voter || voter.comp?.isAfk || !this.table.seatOf(voter)) return;
          if (tm.comp.kickVotes.has(pid)) return;
          this.addKickVote(tm, pid);
          this.table.view.broadcast();
        });
      }, delay);
      c.voteTimers.push(t);
    }
  }

  private addKickVote(targetMeta: PlayerMeta, voterId: string): void {
    const c = targetMeta.comp!;
    c.kickVotes.add(voterId);
    if (c.graceDeadlineAt !== null) return;
    const eligible = new Set(this.activeNonAfkPlayerIds(targetMeta.playerId));
    const votes = [...c.kickVotes].filter((v) => eligible.has(v)).length;
    if (!hasKickMajority(votes, eligible.size)) return;
    // Majority: 8 s "Noch da?" grace period for the AFK player.
    c.graceDeadlineAt = this.table.now() + this.table.timings.afkGraceMs;
    const targetId = targetMeta.playerId;
    c.graceTimer = setTimeout(() => {
      void this.table.enqueue(async () => {
        await this.onAfkGraceOver(targetId);
        this.table.view.broadcast();
      });
    }, this.table.timings.afkGraceMs);
  }

  private async onAfkGraceOver(playerId: string): Promise<void> {
    const meta = this.table.players.get(playerId);
    const c = meta?.comp;
    if (!meta || !c || !c.isAfk || c.graceDeadlineAt === null) return;
    c.graceTimer = null;
    c.graceDeadlineAt = null;
    c.pendingKick = true;
    const seat = this.table.seatOf(meta);
    if (!seat) return;
    // Still holding live cards in a running hand: removed once out of the pot (fast fold) or when the hand ends.
    if (this.table.hand && this.table.hand.phase !== 'complete' && this.table.isLive(seat)) return;
    await this.executeAfkKick(meta);
  }

  async executeAfkKick(meta: PlayerMeta): Promise<void> {
    if (!this.table.seatOf(meta)) return;
    if (meta.isBot) {
      this.table.bots.retire(meta);
      this.table.bots.sync();
      return;
    }
    for (const cid of meta.connIds) this.table.sendError(cid, 'AFK_KICKED', 'Du wurdest wegen Abwesenheit vom Tisch entfernt.');
    const remaining = this.settleExit(meta, 'afk_kick');
    this.table.bots.sync();
    await this.table.seating.cashOut(meta.playerId, remaining);
  }

  async onReconnectGraceOver(playerId: string): Promise<void> {
    const meta = this.table.players.get(playerId);
    if (!meta?.comp) return;
    meta.comp.disconnectTimer = null;
    if (meta.connIds.size > 0 || !this.table.seatOf(meta)) return;
    await this.leave(meta, 'disconnect');
    this.table.view.broadcast();
  }

  /** Leave (button, 90 s disconnect): settled now, or after the hand when the player is all-in / in a runout. */
  async leave(meta: PlayerMeta, reason: CompetitiveSessionSettlement['reason']): Promise<void> {
    const seat = this.table.seatOf(meta);
    if (!seat || !meta.comp) return;
    if (this.table.hand?.pending || this.table.seating.mustStayInHand(seat)) {
      meta.leavePending = true;
      meta.sitOutRequested = true;
      meta.autoFoldPending = false;
      meta.comp.exitReason = reason;
      return;
    }
    const remaining = this.settleExit(meta, reason);
    this.table.bots.sync();
    this.table.view.broadcast();
    await this.table.seating.cashOut(meta.playerId, remaining);
  }

  /**
   * Vacates a competitive seat and settles the session: payout, session RP and — before the orbit commitment is met —
   * the early-leave penalty (escrow forfeits, strike escalation). The settlement goes to the player's sockets and
   * stays in the departed memory for a socket that comes back later. Returns the chips to cash out.
   */
  settleExit(meta: PlayerMeta, reason: CompetitiveSessionSettlement['reason']): number {
    const c = meta.comp!;
    const tier = this.table.competitiveTier()!;
    const connIds = [...meta.connIds];
    const activePlayersCount = this.activeNonAfkPlayerIds(null).length;
    const remaining = this.table.seating.vacate(meta);
    const netChips = remaining - c.buyInTotal;
    const escrowRp = calculateSessionRpDelta(netChips, tier.bigBlind, this.ratesOf(c), c.bestNetChips);
    const commitmentFulfilled = c.activeHands >= tier.requiredActiveHands;
    const isBroke = remaining <= 0;
    const result = evaluateEarlyLeavePenalty({
      tier,
      commitmentFulfilled,
      isBroke,
      activePlayersCount,
      strikesInLast24h: c.strikesInLast24h,
      escrowRp,
      currentRp: c.currentRp,
    });
    const settlement: CompetitiveSessionSettlement = {
      id: randomHex(8),
      roomCode: this.table.roomCode,
      tierId: tier.id,
      reason: isBroke && reason === 'leave' ? 'broke' : reason,
      buyInTotal: c.buyInTotal,
      payoutChips: remaining,
      netChips,
      activeHandsPlayed: c.activeHands,
      requiredActiveHands: tier.requiredActiveHands,
      commitmentFulfilled,
      escrowRp,
      escrowForfeited: result.escrowForfeited,
      rpDeduction: result.rpDeduction,
      rpDelta: result.rpDelta,
      penaltyApplied: result.penaltyApplied,
      severity: result.severity,
      strikeCount: result.nextStrikeCount,
      newLockDurationMs: result.lockDurationMs,
      ...(meta.accountId ? { account: { rpBefore: c.currentRp - c.challengeRp, rpAfter: result.nextRp, challengeRp: c.challengeRp } } : {}),
    };
    if (meta.accountId) this.table.challenges.settle(meta.accountId, settlement, tier.bigBlind);
    for (const cid of connIds) this.table.send(cid, { type: 'competitive:sessionSettled', settlement });
    const gone = this.table.seating.departed.get(meta.playerId);
    if (gone) gone.settlement = settlement;
    this.table.host.ensure();
    return remaining;
  }
}
