import { drawRabbitHuntCards, type ServerSeatState } from '../../shared/engine/pokerEngine';
import type { ClientMessage } from '../../shared/types/protocol';
import { shownBluff } from '../botReactions';
import { byWinnerThenSeat, type HandState, type PlayerMeta } from './model';
import type { Table } from './table';

/**
 * Server-side show-card guard (pure). Show One / Show Both is accepted only while the hand is complete, its
 * post-hand window is open, and the message names exactly that hand.
 */
export function isShowWindowOpen(input: {
  handPhase: HandState['phase'] | null;
  handId: string | null;
  showWindowHandId: string | null;
  requestedHandId: string;
}): boolean {
  const { handPhase, handId, showWindowHandId, requestedHandId } = input;
  if (handPhase !== 'complete' || !handId) return false;
  return showWindowHandId === handId && requestedHandId === handId;
}

/** Cards shown after a hand: the own cards, and the board cards that would have come. */
export class Reveal {
  constructor(private readonly table: Table) {}

  handleShowCards(
    connId: string,
    meta: PlayerMeta,
    msg: Extract<ClientMessage, { type: 'game:showCards' }>
  ): void {
    const hand = this.table.hand;
    const seat = this.table.seatOf(meta);
    // Strict guard: only the hand that just ended, only inside its post-hand window. A late click from the previous
    // hand (handId mismatch) or any click while a hand is dealt / being played never reveals a card.
    const allowed = isShowWindowOpen({
      handPhase: hand?.phase ?? null,
      handId: hand?.handId ?? null,
      showWindowHandId: this.table.state.showWindowHandId ?? null,
      requestedHandId: msg.handId,
    });
    if (!hand || !allowed || !seat || !hand.contrib.has(meta.playerId)) {
      this.table.sendError(connId, 'SHOW_NOT_ALLOWED', 'Karten zeigen ist gerade nicht möglich.');
      return;
    }
    if (msg.mode === 'none') return; // muck: nothing revealed
    this.show(meta, seat, hand, msg.mode, msg.cardIndex ?? 0);
  }

  /** Puts the chosen hole card(s) on the felt and into the ledger. Callers have checked the show window. */
  show(meta: PlayerMeta, seat: ServerSeatState, hand: HandState, mode: 'both' | 'one', cardIndex: number): void {
    if (!seat.serverHoleCards || seat.serverHoleCards.length !== 2) return;
    const add = mode === 'both' ? [0, 1] : [cardIndex];
    const merged = new Set([...(seat.shownCardIndices ?? []), ...add]);
    if (merged.size === (seat.shownCardIndices?.length ?? 0)) return; // already on the felt
    seat.shownCardIndices = [...merged].sort((a, b) => a - b);
    seat.revealSeq = (seat.revealSeq ?? 0) + 1; // broadcast to every client: throw the new card(s) onto the table
    // Ledger "Letzte Hand": a winner who shows after a fold-win gets exactly the shown card(s) in the log.
    const log = this.table.state.lastHandLog;
    if (log && log.handId === hand.handId) {
      const shown = seat.shownCardIndices;
      const cards = seat.serverHoleCards;
      const visible = [0, 1].map((i) => (shown.includes(i) ? cards[i] ?? null : null));
      const isWinner = log.winners.some((w) => w.playerId === meta.playerId);
      if (isWinner) {
        const had = log.revealedHoleCards?.[meta.playerId];
        log.revealedHoleCards = { ...log.revealedHoleCards, [meta.playerId]: visible.map((c, i) => c ?? had?.[i] ?? null) };
      }
      // Every player who shows (winner, loser or folded) joins the ledger's revealed hands with exactly the shown card(s).
      const hands = (log.revealedHands ?? []).filter((r) => r.playerId !== meta.playerId);
      const prev = log.revealedHands?.find((r) => r.playerId === meta.playerId);
      hands.push({
        ...prev,
        seatIndex: seat.seatIndex,
        playerId: meta.playerId,
        playerName: prev?.playerName ?? hand.names.get(meta.playerId) ?? seat.name,
        cards: visible.map((c, i) => c ?? prev?.cards[i] ?? null),
        isWinner,
      });
      log.revealedHands = hands.sort(byWinnerThenSeat);
      if (shownBluff(log, meta.playerId)) {
        for (const id of hand.contrib.keys()) if (id !== meta.playerId) this.table.botSocial.react(id, 'bluffShown', meta.playerId);
      }
      this.table.challenges.afterShow(meta, hand, log);
      this.table.keptHands.showed(hand, meta.playerId, visible);
      this.table.evening.showed(log, meta.playerId, visible);
    }
  }

  /**
   * "Letzte Karten aufdecken": the player on the dealer seat of a hand that ended early may reveal, once, the
   * community cards that would have come. Cards come from the hand's real remaining deck (server-only until now)
   * in deal order. Pot, winners, `board` and `lastHandLog.board` stay untouched; the post-hand window restarts
   * once so every client sees the reveal before the next hand.
   */
  handleRevealRemainingBoard(connId: string, meta: PlayerMeta): void {
    const hand = this.table.hand;
    const reject = (message: string) => this.table.sendError(connId, 'REVEAL_NOT_ALLOWED', message);
    if (!hand || hand.phase !== 'complete') return reject('Aufdecken geht erst, wenn die Hand vorbei ist.');
    if (this.table.state.board.length >= 5) return reject('Das Board liegt schon komplett.');
    if ((this.table.state.rabbitHuntCards?.length ?? 0) > 0 || !this.table.state.canDealerRevealRemainingBoard) {
      return reject('Die Karten wurden in dieser Hand schon aufgedeckt.');
    }
    const dealerSeat = this.table.state.seats[hand.dealerSeat];
    if (!dealerSeat || dealerSeat.playerId !== meta.playerId || meta.seatIndex !== hand.dealerSeat) {
      return reject('Nur der Spieler mit dem Dealer-Button darf aufdecken.');
    }
    const cards = drawRabbitHuntCards(hand.deck, this.table.state.board.length);
    if (cards.length !== 5 - this.table.state.board.length) return reject('Aufdecken ist gerade nicht möglich.');
    this.table.state.rabbitHuntCards = cards;
    this.table.state.canDealerRevealRemainingBoard = false;
    this.table.keptHands.uncovered(hand, cards);
    this.table.state.actionSeq += 1;
    const hold = Math.max(this.table.timings.showWindowMs, this.table.timings.rabbitHuntHoldMs);
    this.table.handEnd.schedulePause(hand.handId, hold);
  }
}
