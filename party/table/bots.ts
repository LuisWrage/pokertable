import type { CompetitiveTier } from '../../src/competitive/tiers';
import { lookForBot, rimForPersona } from '../botLook';
import { between, createProfile, playsLike } from '../botProfile';
import { skillFor } from '../botSkill';
import { drawStayHands } from '../publicCrowd';
import { randomHex } from '../roomConfig';
import { styleOf } from '../social/persona';
import { nameKeyOf, newCounts, newPlayerId, type PlayerMeta } from './model';
import type { Table } from './table';

/** Who sits at an intro round when the new player comes in. */
const INTRO_OTHERS = 4;

/** Which chairs bots take and when they leave again. */
export class Bots {
  classicSeat = -1;

  constructor(private readonly table: Table) {}

  /**
   * Brings the bot seats in line with `fillEmptySeatsWithBots`:
   *  on  — every free chair gets a bot (sitting out until the next deal if a hand is running), bots that were
   *        about to leave stay, and with at least one seated human the table deals on its own;
   *  off — bots that are not holding cards leave at once, bots still in the hand leave right after it.
   */
  sync(): void {
    this.table.companions.review();
    if (this.table.publicCasual) {
      if (!this.table.hasAudience()) { this.table.arrivals.cancel(); return; }
      if (this.table.intro && this.table.handCounter === 0 && !this.table.humanSeatedCount()) {
        // The others sit there already; the first hand waits for the person it is meant for.
        if (!this.table.state.seats.some(Boolean)) for (let i = 1; i <= INTRO_OTHERS; i++) this.add(i);
        return;
      }
      this.table.autoDeal = true;
      if (!this.table.hand && this.table.handCounter === 0 && !this.table.state.seats.some(Boolean)) {
        const initial = between([2, 3], this.table.botRng);
        for (let i = 0; i < initial; i++) this.add(i);
        this.table.dealing.start();
        // Cold start only. Play real legal moves on the dealt deck, never synthesize cards or a pot.
        const target = between([0, 3], this.table.botRng);
        for (let i=0; i<24 && this.table.state.board.length < (target ? target + 2 : 0); i++) {
          const index = this.table.state.activeSeatIndex;
          if (index === null || !this.table.isBotSeat(index)) break;
          const seat = this.table.state.seats[index]!;
          const move = this.table.botTurns.move(seat, this.table.players.get(seat.playerId)!);
          if (this.table.betting.apply(index, move.action, move.amount, 'bot')) break;
        }
      }
      this.table.arrivals.schedule();
      this.table.dealing.scheduleAutoStart();
      return;
    }
    if (this.table.isOpenTable()) {
      if (!this.table.hasAudience()) { this.table.arrivals.cancel(); return; }
      if (this.table.humanSeatedCount()) this.table.autoDeal = true;
      this.table.arrivals.schedule();
      this.table.dealing.scheduleAutoStart();
      return;
    }
    if (this.table.isCompetitive()) {
      this.syncOpponents();
      return;
    }
    if (!this.table.state.config.fillEmptySeatsWithBots) {
      this.table.arrivals.cancel();
      this.table.botSocial.cancelAll();
      for (const meta of [...this.table.players.values()]) {
        if (!meta.isBot || meta.companion) continue;
        const seat = this.table.seatOf(meta);
        if (seat && this.table.hand && this.table.isLive(seat)) {
          meta.leavePending = true; // plays the hand to the end, gets up when the table is cleared
          meta.sitOutRequested = true;
        } else {
          this.remove(meta);
        }
      }
      return;
    }
    for (const meta of this.table.players.values()) {
      if (meta.isBot && meta.leavePending && !meta.kicked && !meta.companion) {
        meta.leavePending = false;
        meta.sitOutRequested = false;
      }
    }
    for (let i = 0; i < this.table.state.config.maxSeats; i++) {
      if (this.table.state.seats[i] || this.table.chairs.claimed.has(i)) continue;
      if (this.table.arrivals.coolingSeats.has(i) && this.table.humanSeatedCount()) this.table.arrivals.schedule();
      else this.add(i);
    }
    if (!this.table.humanSeatedCount()) this.table.arrivals.cancel();
    if (this.table.humanSeatedCount() > 0 || (this.table.autoDeal && this.table.hasAudience())) {
      this.table.autoDeal = true;
      this.table.dealing.scheduleAutoStart();
    }
  }

  /** `friend`: name of somebody a party brought along. */
  add(seatIndex: number, friend?: string): void {
    this.table.arrivals.coolingSeats.delete(seatIndex);
    const cfg = this.table.state.config;
    const profile = createProfile(this.table.botRng, this.table.now(), this.table.isCompetitive());
    if (this.table.isOpenTable()) profile.handLimit = drawStayHands(this.table.botRng);
    const tier = this.table.competitiveTier();
    const classic = !friend && this.table.publicCasual && seatIndex === this.classicSeat;
    // Everybody but the marked bots of private tables and the classic one of a public round stands for a person.
    const persona = Boolean(friend || tier || (this.table.isPublic() && !classic));
    const name = friend ?? this.table.names.pick(persona);
    if (persona) playsLike(profile, styleOf(name));
    if (friend) profile.handLimit = this.table.companions.stayHands();
    const playerId = persona || classic ? newPlayerId() : `bot-${seatIndex}-${randomHex(4)}`;
    // Competitive: a simulated opponent with a random buy-in inside the tier's range (whole big blinds).
    const stack = tier ? this.randomBuyIn(tier) : cfg.startingStack;
    const meta: PlayerMeta = {
      playerId,
      visitId: newPlayerId(),
      joinedMs: this.table.now(),
      seatToken: '',
      name,
      seatIndex,
      connIds: new Set(),
      sitOutRequested: false,
      autoFoldPending: false,
      pendingStackGrant: 0,
      lastEmojiTs: Number.NEGATIVE_INFINITY,
      totalBuyIn: stack,
      rebuyCount: 0,
      leavePending: false,
      kicked: false,
      tomatoCharge: null,
      isBot: true,
      ...(persona ? { persona, skill: skillFor(tier?.id, this.table.botRng) } : {}),
      ...(friend ? { companion: true } : {}),
      profile,
      isSimulatedOpponent: Boolean(tier),
      comp: tier ? this.table.competitive.newTrack(stack, 0, 0) : null,
      accountId: null,
      ...newCounts(),
    };
    this.table.players.set(playerId, meta);
    this.table.seating.ledgerOrder.set(playerId, ++this.table.seating.ledgerSeq);
    this.table.state.seats[seatIndex] = {
      seatIndex,
      playerId,
      name,
      stack,
      currentBet: 0,
      totalCommitted: 0,
      // Sat down during a running hand: waits for the next deal.
      status: this.table.hand ? 'sitting_out' : 'active',
      isHost: false,
      isConnected: true,
      hasCards: false,
      holeCards: null,
      serverHoleCards: null,
      // A private table names its bots. A friend is none, there or anywhere.
      ...(friend ? {} : { isBot: true, reservedForPlayerId: null }),
      ...(persona ? {} : { isExplicitBot: true }),
      // Some bots wear nothing, some one piece, some a whole set; whoever stands for a person always comes in the same look.
      ...lookForBot({ name, playerId, regular: persona, tier: profile.inventory, explicit: !persona }, this.table.now()),
      ...(persona ? rimForPersona(name, this.table.now(), tier?.unlockRp ?? 0) : {}),
      ...(tier ? { isSimulatedOpponent: true } : {}),
    };
  }

  /** Bot leaves its chair now (folds first if it was still live). Its ledger row stays. */
  remove(meta: PlayerMeta): void {
    if (!meta.isBot) return;
    const seatIndex = meta.seatIndex;
    this.table.seating.vacate(meta);
    if (seatIndex !== null) {
      const r = this.table.chairs.promised.get(seatIndex);
      // A reservation only makes sense while a bot sits there; an empty chair can simply be taken.
      if (r && !this.table.state.seats[seatIndex]) this.table.chairs.promised.delete(seatIndex);
    }
  }

  /** A human took a bot's name: the bot picks another one. */
  renameThoseCalled(nameKey: string): void {
    for (const meta of this.table.players.values()) {
      if (!meta.isBot || meta.companion || nameKeyOf(meta.name) !== nameKey) continue;
      if (meta.persona) this.table.names.release(meta.name);
      meta.name = this.table.names.pick(Boolean(meta.persona));
      const seat = this.table.seatOf(meta);
      if (seat) seat.name = meta.name;
    }
  }

  /** Recover an already empty, undealt private seat. In-hand busts retire before this point. */
  rebuyBusted(): void {
    if (this.table.isCompetitive()) return;
    for (const meta of this.table.players.values()) {
      if (!meta.isBot || (meta.companion && !this.table.isPublic())) continue;
      const seat = this.table.seatOf(meta);
      if (!seat || seat.stack + meta.pendingStackGrant > 0) continue;
      const amount = this.table.state.config.startingStack;
      seat.stack = amount;
      meta.totalBuyIn += amount;
      meta.rebuyCount += 1;
      seat.status = this.table.idleStatus(seat, meta);
    }
  }

  /** Random simulated buy-in between the tier's min and max, in whole big blinds. */
  private randomBuyIn(tier: CompetitiveTier): number {
    const steps = Math.floor((tier.maxBuyIn - tier.minBuyIn) / tier.bigBlind);
    const k = Math.min(steps, Math.floor(this.table.botRng() * (steps + 1)));
    return tier.minBuyIn + k * tier.bigBlind;
  }

  private syncOpponents(): void {
    if (this.table.humanSeatedCount() === 0 && this.table.chairs.promised.size === 0 && !(this.table.autoDeal && this.table.hasAudience())) {
      // Nobody real at the table any more: the simulated opponents leave too (no bots-only table).
      for (const meta of [...this.table.players.values()]) {
        if (!meta.isBot) continue;
        const seat = this.table.seatOf(meta);
        if (seat && this.table.hand && this.table.isLive(seat)) {
          meta.leavePending = true;
          meta.sitOutRequested = true;
        } else {
          this.remove(meta);
        }
      }
      this.table.arrivals.cancel();
      this.table.botSocial.cancelAll();
      return;
    }
    for (const meta of this.table.players.values()) {
      if (meta.isBot && meta.leavePending && !meta.comp?.pendingKick) {
        meta.leavePending = false;
        meta.sitOutRequested = false;
      }
    }
    if (this.table.codePool) {
      // Matchmaker table: arrivals only through matchFill (never on ranked), no local fill.
    } else if (this.table.timings.botArrivalMs === 0) {
      for (let i = this.table.arrivals.freeSeat(); i >= 0; i = this.table.arrivals.freeSeat()) this.add(i);
    } else this.table.arrivals.schedule();
    this.table.autoDeal = true;
    this.table.dealing.scheduleAutoStart();
  }

  retire(meta: PlayerMeta): void {
    const seatIndex = meta.seatIndex;
    this.remove(meta);
    if (seatIndex !== null) this.table.arrivals.coolingSeats.add(seatIndex);
  }
}
