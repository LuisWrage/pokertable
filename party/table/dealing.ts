import { computeBlindAndFirstActorSeats } from '../../shared/engine/pokerEngine';
import type { CardCode } from '../../shared/types/protocol';
import { balancing } from '../config/balancing.config';
import { outboxFull, pruneDelivered } from '../persistence/outbox';
import { pruneForCapacity } from '../persistence/transport';
import { randomHex } from '../roomConfig';
import type { HandState } from './model';
import type { Table } from './table';

/** Starting a hand and dealing: blinds, hole cards, streets, the runout after an all-in. */
export class Dealing {
  private autoStartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: Table) {}

  /** Once a game has started, a connected spectator or busted seat may keep watching. */
  private canDeal(eligible: number[]): boolean {
    if (this.table.tournament.hasBegun()) return this.table.tournament.isRunning() && eligible.length >= 2 && this.table.hasAudience();
    return eligible.length >= 2 && (eligible.some((i) => !this.table.isBotSeat(i)) || (this.table.autoDeal && this.table.hasAudience()));
  }

  private eligible(): number[] {
    const out: number[] = [];
    for (const seat of this.table.state.seats) {
      if (!seat) continue;
      const meta = this.table.players.get(seat.playerId);
      if (!meta || (!this.table.tournament.isRunning() && (meta.sitOutRequested || !seat.isConnected))) continue;
      if (seat.stack <= 0) continue;
      out.push(seat.seatIndex);
    }
    return out;
  }

  scheduleAutoStart(): void {
    if (!this.table.autoDeal || this.table.hand || this.table.state.dealChoice || this.table.state.isPaused || this.autoStartTimer) return;
    const eligible = this.eligible();
    if (!this.canDeal(eligible)) return;
    const opening = this.table.isCompetitive() && this.table.handCounter === 0;
    if (opening && eligible.length < 3 && this.table.humanSeatedCount() === 1) return;
    this.autoStartTimer = setTimeout(() => {
      void this.table.enqueue(() => {
        this.autoStartTimer = null;
        if (this.start()) this.table.view.broadcast();
      });
    }, opening && this.table.timings.botArrivalMs === null
      ? balancing.publicTable.fresh.countdownSeconds * 1000 : this.table.timings.autoStartDelayMs);
  }

  /** The next hand. With the three-card rule the dealer is asked first and the cards follow the answer. */
  start(): boolean {
    const { state } = this.table;
    if (state.dealChoice) return true;
    if (!state.config.threeCardRule) return this.deal(2);
    if (this.table.hand || state.isPaused) return false;
    const eligible = this.eligible();
    if (!this.canDeal(eligible)) return false;
    this.clearAutoStartTimer();
    this.table.clock.clear();
    this.table.threeCards.ask(this.nextDealer(eligible));
    return true;
  }

  private nextDealer(eligible: number[]): number {
    return eligible.find((i) => i > this.table.state.dealerSeatIndex) ?? eligible[0];
  }

  /** `chosenDealer`: whoever was asked keeps the button; without one it moves on. */
  deal(cardsEach: 2 | 3, chosenDealer: number | null = null): boolean {
    if (this.table.hand || this.table.state.isPaused) return false;
    const eligible = this.eligible();
    if (!this.canDeal(eligible)) return false;
    // Reserve room for the next event before taking blinds. One hand at a time per room.
    if (this.table.storage) {
      try {
        if (outboxFull(this.table.storage)) {
          pruneDelivered(this.table.storage, this.table.now());
          pruneForCapacity(this.table.storage);
          if (outboxFull(this.table.storage)) {
            this.table.settlement.halt('outbox_full');
            return false;
          }
        }
      } catch (err) {
        this.table.logger.error('[outbox] capacity check failed', err);
        this.table.settlement.halt('storage_error');
        return false;
      }
    }
    this.clearAutoStartTimer();
    this.table.clock.clear();

    this.table.setup.applyPendingBlinds();
    this.table.tournament.beforeDeal(eligible.map((i) => this.table.state.seats[i]!.playerId));
    const cfg = this.table.state.config;
    const dealer = chosenDealer !== null && eligible.includes(chosenDealer) ? chosenDealer : this.nextDealer(eligible);
    const pos = computeBlindAndFirstActorSeats(eligible, dealer);

    this.table.handCounter += 1;
    const handId = `${this.table.handCounter}-${randomHex(this.table.storage ? 16 : 3)}`;
    const deck = [...this.table.deckFactory()];
    const hand: HandState = {
      handId,
      startedAt: this.table.now(),
      deck,
      dealerSeat: dealer,
      sbSeat: pos.sbSeat,
      bbSeat: pos.bbSeat,
      smallBlind: cfg.smallBlind,
      bigBlind: cfg.bigBlind,
      starts: new Map(), who: new Map(), awards: [],
      contrib: new Map(),
      names: new Map(),
      toAct: new Set(),
      raiseLocked: new Set(),
      lastFullRaiseSize: cfg.bigBlind,
      actions: [],
      timedOut: new Set(),
      sawFlop: false,
      phase: cardsEach === 3 ? 'discard' : 'betting',
      threeCards: cardsEach === 3,
      reachedShowdown: false,
      raisesThisStreet: 0,
      preflopAggressor: null,
    };
    this.table.hand = hand;

    for (const seat of this.table.state.seats) {
      if (!seat) continue;
      const meta = this.table.players.get(seat.playerId)!;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.revealSeq = undefined;
      seat.lastActionLabel = undefined;
      if (meta.comp) {
        meta.comp.actedThisHand = false;
        meta.comp.hadTurnThisHand = false;
        meta.comp.hadTimeoutThisHand = false;
      }
      if (eligible.includes(seat.seatIndex)) {
        seat.status = 'active';
        seat.serverHoleCards = [];
        hand.starts.set(seat.playerId, { startChips: seat.stack, visitId: meta.visitId });
        hand.who.set(seat.playerId, { ai: meta.isBot, joinedMs: meta.joinedMs ?? hand.startedAt });
        hand.contrib.set(seat.playerId, { playerId: seat.playerId, seatIndex: seat.seatIndex, committed: 0, folded: false });
        hand.names.set(seat.playerId, seat.name);
      } else {
        seat.status = this.table.idleStatus(seat, meta);
      }
    }

    this.table.keptHands.begin(hand);

    // Card by card, starting left of the button.
    const order = this.table.clockwiseFrom((dealer + 1) % cfg.maxSeats).filter((i) => eligible.includes(i));
    for (let round = 0; round < cardsEach; round++) {
      for (const i of order) this.table.state.seats[i]!.serverHoleCards!.push(this.drawCard());
    }

    Object.assign(this.table.state, {
      handId,
      street: 'preflop',
      board: [],
      sidePots: [],
      dealerSeatIndex: dealer,
      sbSeatIndex: pos.sbSeat,
      bbSeatIndex: pos.bbSeat,
      activeSeatIndex: null,
      turnDeadlineTs: null,
      currentHighBet: cfg.bigBlind,
      minRaiseTo: cfg.bigBlind * 2,
      rabbitHuntCards: [],
      uncalledReturn: null,
      twiceOffer: null,
      twice: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
      deck,
    });

    for (const id of hand.contrib.keys()) {
      const p = this.table.players.get(id)?.profile;
      if (p && ++p.hands === 1) this.table.botSocial.react(id, 'joined');
    }
    this.postBlind(pos.sbSeat, cfg.smallBlind, 'SB');
    this.postBlind(pos.bbSeat, cfg.bigBlind, 'BB');
    this.table.state.potTotal = this.table.committedTotal();
    hand.toAct = new Set(this.table.betting.ableSeatIndices());
    if (hand.phase === 'discard') this.table.threeCards.begin(pos.preflopFirstSeat);
    else this.table.betting.continue(pos.preflopFirstSeat, true);
    return true;
  }

  private drawCard(): CardCode {
    const card = this.table.hand!.deck.shift();
    if (!card) throw new Error('Deck exhausted');
    return card;
  }

  private postBlind(seatIndex: number, amount: number, label: string): void {
    const seat = this.table.state.seats[seatIndex]!;
    const pay = Math.min(amount, seat.stack);
    this.table.betting.commitChips(seat, pay);
    seat.lastActionLabel = `${label} ${pay}`;
    if (seat.stack === 0) seat.status = 'allin';
  }

  dealNextStreet(): void {
    const hand = this.table.hand!;
    this.drawCard(); // burn
    switch (this.table.state.street) {
      case 'preflop':
        this.table.state.board = [...this.table.state.board, this.drawCard(), this.drawCard(), this.drawCard()];
        this.table.state.street = 'flop';
        hand.sawFlop = true;
        break;
      case 'flop':
        this.table.state.board = [...this.table.state.board, this.drawCard()];
        this.table.state.street = 'turn';
        break;
      case 'turn':
        this.table.state.board = [...this.table.state.board, this.drawCard()];
        this.table.state.street = 'river';
        break;
      default:
        throw new Error(`Cannot deal after ${this.table.state.street}`);
    }
    this.table.state.actionSeq += 1;
  }

  /** Betting is closed (all-in): table the live hands and run the board out street by street. */
  startRunout(): void {
    const hand = this.table.hand!;
    hand.phase = 'runout';
    hand.publicBoardAtLock = [...this.table.state.board];
    for (const c of this.table.liveContribs()) {
      const seat = this.table.state.seats[c.seatIndex];
      if (seat && seat.playerId === c.playerId) {
        seat.shownCardIndices = [0, 1];
        seat.revealSeq = (seat.revealSeq ?? 0) + 1;
      }
    }
    if (!this.table.runTwice.ask()) this.runOut();
  }

  runOut(): void {
    const { runoutStepMs, firstRunHoldMs } = this.table.timings;
    if (this.table.state.street !== 'river') {
      this.afterStep(runoutStepMs, () => this.dealNextStreet());
    } else if (this.table.hand!.twice && !this.table.hand!.twice.first) {
      // The last card is read before the first half has a winner, and the winner before the cards go.
      this.afterStep(runoutStepMs, () => {
        this.table.runTwice.closeFirst();
      }, () => this.afterStep(firstRunHoldMs, () => this.table.runTwice.openSecond()));
    } else {
      this.table.handEnd.showdown();
    }
  }

  private afterStep(ms: number, step: () => void, next: () => void = () => this.runOut()): void {
    const { handId } = this.table.hand!;
    this.table.clock.schedule(ms, () => {
      if (this.table.hand?.handId !== handId || this.table.hand.phase !== 'runout') return;
      step();
      next();
      this.table.view.broadcast();
    });
  }

  clearAutoStartTimer(): void {
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer);
    this.autoStartTimer = null;
  }
}
