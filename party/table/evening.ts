import { evaluateHand } from '../../shared/engine/pokerEngine';
import { bestFive } from '../../shared/social/career';
import type { CardCode, HandLogEntry } from '../../shared/types/protocol';
import type { HandState } from './model';
import type { Table } from './table';

const FULL_HOUSE = 6;
/** A strong hand is told rather than a pot that is so many big blinds larger, per step from the full house on. */
const STRONG_HAND_BB = 50;
/** Several people may open the next table at the same moment: the first one is it for so long. */
const ONE_NEXT_MS = 10 * 60_000;

/**
 * What a private round will be remembered for: how long it went, the hand and the boldest bluff of the evening. Only what
 * lay open on the table goes in, so everybody there may read it.
 */
export class Evening {
  private bestWorth = -1;
  private nextAt = Number.NEGATIVE_INFINITY;
  private readonly players = new Set<string>();

  constructor(private readonly table: Table) {}

  /** The hand is over and paid. */
  afterHand(hand: HandState, log: HandLogEntry): void {
    const { table } = this;
    if (table.isPublic() || table.isCompetitive()) return;
    for (const playerId of hand.contrib.keys()) this.players.add(playerId);
    const evening = table.state.evening ?? { hands: 0, startedAt: hand.startedAt, endedAt: 0, best: null, bluff: null };
    table.state.evening = { ...evening, hands: evening.hands + 1, endedAt: log.timestamp };
    const [winner] = log.winners;
    if (!winner) return;
    const cards = log.revealedHands?.find((h) => h.playerId === winner.playerId)?.cards.filter((c): c is CardCode => c !== null);
    const board = log.twice && !log.twice.second.includes(winner.playerId) ? log.twice.board : log.board;
    const five = cards?.length === 2 && board.length === 5 ? bestFive(cards, board) : null;
    const strength = five ? Math.max(0, evaluateHand(five).category - FULL_HOUSE + 1) : 0;
    const worth = winner.amount / hand.bigBlind + strength * STRONG_HAND_BB;
    if (worth <= this.bestWorth) return;
    this.bestWorth = worth;
    table.state.evening.best = { name: winner.name, chips: winner.amount, ...(winner.handName ? { hand: winner.handName } : {}), cards: five ?? [] };
  }

  /** The winner of a hand nobody called laid both cards open: with nothing in them it was a bluff. */
  showed(log: HandLogEntry, playerId: string, cards: Array<CardCode | null>): void {
    const evening = this.table.state.evening;
    const winner = log.winners.find((w) => w.playerId === playerId);
    const open = cards.filter((c): c is CardCode => c !== null);
    if (!evening || !winner || winner.handName || open.length !== 2 || log.board.length < 3) return;
    if (evaluateHand([...open, ...log.board]).category > 0 || winner.amount <= (evening.bluff?.chips ?? 0)) return;
    this.table.state.evening = { ...evening, bluff: { name: winner.name, chips: winner.amount, cards: open } };
  }

  /** Somebody who played here has opened the next table and asks everybody over. */
  goOn(playerId: string | null, code: string): void {
    const { state } = this.table;
    if (!state.evening || !playerId || !this.players.has(playerId)) return;
    const now = this.table.now();
    if (now - this.nextAt < ONE_NEXT_MS) return;
    const name = state.ledger.find((row) => row.playerId === playerId)?.name;
    if (!name) return;
    this.nextAt = now;
    state.evening = { ...state.evening, next: { code, name } };
  }
}
