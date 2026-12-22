import type { PublicTableState } from '../../src/types/protocol';
import { CONTEXT_VERSION, type LedgerContext } from '../persistence/context';
import { outboxFull, type SettleInput } from '../persistence/outbox';
import { pruneForCapacity } from '../persistence/transport';
import type { PokerTable } from '../pokerTable';
import type { HandState } from './model';

/**
 * Books finished hands durably before anybody gets their chips (party/persistence). Rooms without storage skip this.
 */
export class Settlement {
  constructor(private readonly table: PokerTable) {}

  /**
   * The transport freed space. Lifts ONLY an 'outbox_full' halt (taken before any blinds, so no hand is
   * pending). A 'storage_error' halt holds a frozen hand and stays until an operator acts.
   */
  outboxDrained(): boolean {
    if (this.table.state.settlementError !== 'outbox_full' || !this.table.storage || this.table.hand) return false;
    try {
      pruneForCapacity(this.table.storage);
      if (outboxFull(this.table.storage)) return false;
    } catch (err) {
      this.table.logger.error('[outbox] capacity check failed', err);
      return false;
    }
    this.table.state.settlementError = undefined;
    this.table.host.handlePause(false);
    this.table.view.broadcast();
    return true;
  }

  halt(reason: NonNullable<PublicTableState['settlementError']>): void {
    this.table.clock.clear();
    this.table.host.handlePause(true);
    this.table.state.settlementError = reason;
    this.table.state.nextHandAt = null;
    this.table.view.broadcast();
  }

  eventOf(hand: HandState, settledMs: number, rake: number): SettleInput {
    const results = [...hand.contrib.values()].map(c => {
      const { playerId } = c;
      const start = hand.starts.get(playerId)!;
      const returned = hand.uncalledReturn?.playerId === playerId ? hand.uncalledReturn.amount : 0;
      const won = hand.awards.reduce((n, a) => n + (a.playerId === playerId ? a.chips : 0), 0);
      // A folded player may already have cashed out. The current seat could belong to somebody else.
      return { ...start, playerId, committed: c.committed + returned, returned,
        endChips: start.startChips - c.committed + won, showdown: hand.reachedShowdown && !c.folded };
    });
    const exits = results.filter(r => {
      const m = this.table.players.get(r.playerId);
      return m?.visitId !== r.visitId || m.leavePending || m.comp?.pendingKick || (m.isBot && r.endChips === 0);
    }).map(({ playerId, visitId, endChips }) => ({ playerId, visitId, endChips, exitedMs: settledMs }));
    const context: LedgerContext = {
      v: CONTEXT_VERSION,
      instance: { roomCode: this.table.roomCode, tier: this.table.state.config.competitiveTierId ?? null,
        capacity: this.table.state.config.maxSeats, openedMs: this.table.openedMs },
      players: results.map(r => ({ id: r.playerId, kind: hand.who.get(r.playerId)?.ai ? 'ai' as const : 'human' as const,
        name: hand.names.get(r.playerId) ?? '?' })),
      visits: results.map(r => ({ id: r.visitId, playerId: r.playerId, seat: hand.contrib.get(r.playerId)!.seatIndex,
        joinedMs: Math.min(hand.who.get(r.playerId)?.joinedMs ?? hand.startedAt, hand.startedAt), startChips: r.startChips })),
    };
    return { instanceId: this.table.roomCode, handId: hand.handId, pool: this.table.matchmaking.ledgerPool(),
      bigBlind: hand.bigBlind, startedMs: hand.startedAt, settledMs, rake, results, awards: hand.awards, exits, context,
      stacks: Object.fromEntries(results.map(r => [r.playerId, r.endChips])) };
  }
}
