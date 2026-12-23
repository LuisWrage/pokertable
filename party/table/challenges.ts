import type { SidePot } from '../../src/engine/pokerEngine';
import type { CompetitiveSessionSettlement, HandLogEntry } from '../../src/types/protocol';
import { shownBluff } from '../botReactions';
import { gainsOfCards, gainsOfResult, MIN_PLAYERS } from '../challengeRules';
import type { ConnInfo, HandState, PlayerMeta } from './model';
import type { Table } from './table';

/** So many hands without a win go into the account together: every hand on its own would be a write for nothing. */
const HANDS_TOGETHER = 10;

/** Counts finished hands for the accounts at the table and tells each player what moved. */
export class Challenges {
  constructor(private readonly table: Table) {}

  /** Private rounds count for nobody: friends could hand each other the wins. An intro round has only bots and no clock. */
  private get counts(): boolean {
    return Boolean(this.table.seasonBook) && !this.table.intro && (this.table.isPublic() || this.table.isCompetitive());
  }

  /** The account a seat at a Casual table plays for: the one signed in on its browser. One account, one seat. */
  accountFor(conn: ConnInfo, meta: PlayerMeta): string | null {
    const { account } = conn;
    if (account === 'unreachable') return meta.accountId;
    return account && !this.isSeated(account.id, meta) ? account.id : null;
  }

  isSeated(accountId: string, except?: PlayerMeta): boolean {
    return [...this.table.players.values()].some((m) => m !== except && m.accountId === accountId);
  }

  afterHand(hand: HandState, log: HandLogEntry, pots: readonly SidePot[]): void {
    if (!this.counts) return;
    const full = hand.contrib.size >= MIN_PLAYERS;
    const winnersOf = (potNo: number) => new Set(hand.awards.filter((a) => a.potNo === potNo).map((a) => a.playerId));
    // Whoever is out lost the last chips in the last pot they were part of.
    const knockedOutBy = [...hand.contrib.values()].filter((c) => {
      const won = hand.awards.reduce((n, a) => n + (a.playerId === c.playerId ? a.chips : 0), 0);
      return hand.starts.get(c.playerId)!.startChips - c.committed + won === 0;
    }).map((c) => winnersOf(pots.reduce((last, pot, i) => (pot.eligiblePlayerIds.includes(c.playerId) ? i : last), -1)));

    for (const { playerId, seatIndex } of hand.contrib.values()) {
      const meta = this.table.players.get(playerId);
      if (!meta?.accountId) continue;
      const track = meta.challenges;
      const won = (log.winnerNet?.[playerId] ?? 0) > 0;
      if (!won) track.streak = 0;
      if (!full) continue;
      if (won) track.streak += 1;
      const played = !hand.timedOut.has(playerId);
      if (played) {
        track.hands += 1;
        track.open += 1;
      }
      const result = gainsOfResult({
        won,
        showdown: hand.reachedShowdown,
        potBb: pots.reduce((n, p, i) => n + (winnersOf(i).has(playerId) ? p.amount : 0), 0) / hand.bigBlind,
        knockouts: knockedOutBy.filter((by) => by.has(playerId)).length,
        streak: track.streak,
        handsHere: played ? track.hands : null,
      });
      const hole = this.table.state.seats[seatIndex]?.serverHoleCards ?? [];
      const cards = won && hand.reachedShowdown ? gainsOfCards(hole, log.board, false) : { lines: [], tasks: [] };
      const lines = [...result.lines, ...cards.lines];
      const tasks = [...result.tasks, ...cards.tasks];
      if (lines.length || tasks.length || track.open >= HANDS_TOGETHER) this.book(meta, hand.handId, hand.handId, { lines, tasks }, log.timestamp);
    }
  }

  /** Everybody folded and the winner has just shown a card: with the second one the hand counts like at a showdown. */
  afterShow(meta: PlayerMeta, hand: HandState, log: HandLogEntry): void {
    if (!this.counts || !meta.accountId || hand.contrib.size < MIN_PLAYERS || hand.reachedShowdown) return;
    const seat = this.table.seatOf(meta);
    if (seat?.shownCardIndices?.length !== 2 || (log.winnerNet?.[meta.playerId] ?? 0) <= 0) return;
    const gains = gainsOfCards(seat.serverHoleCards ?? [], log.board, shownBluff(log, meta.playerId));
    if (gains.lines.length || gains.tasks.length) this.book(meta, `${hand.handId}:cards`, hand.handId, gains, log.timestamp);
  }

  /** The player gets up: hands that waited for more go into the account now. */
  leave(meta: PlayerMeta): void {
    if (this.counts && meta.accountId && meta.challenges.open) this.book(meta, `${meta.visitId}:end`, null, { lines: [], tasks: [] }, this.table.now());
  }

  private book(meta: PlayerMeta, id: string, handId: string | null, gains: ReturnType<typeof gainsOfCards>, at: number): void {
    const hands = meta.challenges.open;
    meta.challenges.open = 0;
    this.table.seasonBook!.count(meta.accountId!, `${this.table.roomCode}:${id}`, { hands, ...gains }, at).then(
      (counted) => this.table.enqueue(() => {
        if (!counted) return;
        if (meta.comp) {
          meta.comp.currentRp += counted.rp;
          meta.comp.challengeRp += counted.rp;
        }
        if (!handId || !counted.steps.length) return;
        for (const connId of meta.connIds) this.table.send(connId, { type: 'challenge:steps', handId, steps: counted.steps });
      }),
      (err: unknown) => this.table.logger.error('[challenges] not counted', err),
    );
  }

  /** A finished Competitive session goes into the season of its account. */
  settle(accountId: string, settlement: CompetitiveSessionSettlement, bigBlind: number): void {
    this.table.seasonBook?.settle(accountId, settlement.id!, {
      rpDelta: settlement.rpDelta,
      hands: settlement.activeHandsPlayed,
      netBb: settlement.netChips / bigBlind,
      early: settlement.penaltyApplied,
    }, this.table.now()).catch((err: unknown) => this.table.logger.error('[challenges] session not booked', err));
  }
}
