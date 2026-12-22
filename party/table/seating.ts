import type { ServerSeatState } from '../../src/engine/pokerEngine';
import type { ClientMessage, CompetitiveJoinInfo } from '../../src/types/protocol';
import type { PokerTable } from '../pokerTable';
import { randomHex, safeEqual } from '../roomConfig';
import {
  applyLoadout,
  nameKeyOf,
  newPlayerId,
  sanitizeName,
  type ConnInfo,
  type DepartedPlayer,
  type PlayerMeta,
} from './model';
import { LIMITS } from './options';

/** Sitting down and getting up: buy-in, return with the remembered stack, cash-out, ledger memory. */
export class Seating {
  readonly departed = new Map<string, DepartedPlayer>();
  /** First-buy-in order of every ledger row (keeps the ledger order stable across leave/rejoin). */
  readonly ledgerOrder = new Map<string, number>();
  ledgerSeq = 0;

  constructor(private readonly table: PokerTable) {}

  async handleJoin(
    connId: string,
    conn: ConnInfo,
    msg: Extract<ClientMessage, { type: 'seat:join' }>,
    /** Reservation id that becomes the playerId of a first-time player (bot-seat takeover after a hand). */
    preferredPlayerId?: string
  ) {
    // 0) Password rooms: a valid seat token or the correct password authorizes this socket.
    if (!conn.authorized) {
      const tokenOk = Boolean(msg.playerId && msg.seatToken && this.table.connections.tokenMatches(msg.playerId, msg.seatToken));
      if (!tokenOk && !(await this.table.connections.checkPassword(connId, msg.password))) return;
      if (!this.table.conns.has(connId)) return;
      conn.authorized = true;
      this.table.view.broadcast(); // first state:sync for this socket, even if the join fails below
    }

    // 1) Reconnect of a SEATED player via playerId + seatToken: just rebind the socket.
    if (msg.playerId && msg.seatToken) {
      const known = this.table.players.get(msg.playerId);
      if (known && safeEqual(known.seatToken, msg.seatToken)) {
        const bound = conn.playerId ? this.table.players.get(conn.playerId) : null;
        if (bound && bound !== known) {
          this.table.sendError(connId, 'ALREADY_SEATED', 'Diese Verbindung sitzt bereits am Tisch.');
          return;
        }
        this.table.connections.bind(connId, known);
        const knownSeat = this.table.seatOf(known);
        if (knownSeat && msg.loadout) applyLoadout(knownSeat, msg.loadout);
        this.table.send(connId, { type: 'session:auth', playerId: known.playerId, seatToken: known.seatToken });
        this.table.view.broadcast();
        return;
      }
    }
    if (conn.playerId && this.table.players.has(conn.playerId)) {
      this.table.sendError(connId, 'ALREADY_SEATED', 'Du sitzt bereits am Tisch.');
      return;
    }

    const competitive = this.table.isCompetitive();
    let compJoin: CompetitiveJoinInfo | null = null;
    if (competitive) {
      const tier = this.table.competitiveTier()!;
      if (!msg.competitive) {
        this.table.sendError(connId, 'COMPETITIVE_JOIN_REQUIRED', 'Competitive-Tische startest du aus der Competitive-Lobby.');
        return;
      }
      if (msg.competitive.buyIn < tier.minBuyIn || msg.competitive.buyIn > tier.maxBuyIn) {
        this.table.sendError(connId, 'BUYIN_OUT_OF_RANGE', `Buy-In zwischen ${tier.minBuyIn.toLocaleString('de-DE')} und ${tier.maxBuyIn.toLocaleString('de-DE')} Chips.`);
        return;
      }
      compJoin = msg.competitive;
    }
    // Competitive: the player never picks a chair; the server seats them on a free or simulated seat.
    // Public tables: the chair the matchmaker held for this person (validated below).
    const held = msg.matchReservationId
      ? [...this.table.matchmaking.holds].find(([i, h]) => h.reservationId === msg.matchReservationId && this.table.matchmaking.isHeld(i))?.[0]
      : undefined;
    if (msg.matchReservationId && held === undefined) {
      this.table.sendError(connId, 'RESERVATION_EXPIRED', 'Deine Platzreservierung ist abgelaufen. Bitte such erneut.');
      return;
    }
    const invited = this.table.isOpenTable() && conn.invited;
    const seatIndex = this.table.isPublic()
      ? (preferredPlayerId !== undefined && !this.table.isOpenTable() ? msg.seatIndex : this.table.chairs.forPublicGuest(connId, invited, msg.seatIndex, preferredPlayerId !== undefined))
      : held !== undefined ? held : competitive ? this.table.chairs.forCompetitivePlayer(msg.seatIndex) : msg.seatIndex;
    if (this.table.isPublic() && seatIndex < 0) {
      this.table.sendError(connId, 'TABLE_FULL', 'Dieser Tisch ist voll. Wähle den nächsten Tisch.');
      return;
    }
    if (competitive && seatIndex < 0) {
      this.table.sendError(connId, 'TABLE_FULL', 'Dieser Competitive-Tisch ist voll.');
      return;
    }
    if (seatIndex < 0 || seatIndex >= this.table.state.config.maxSeats) {
      this.table.sendError(connId, 'INVALID_SEAT', 'Diesen Platz gibt es nicht.');
      return;
    }
    const name = sanitizeName(msg.name);
    if (!name) {
      this.table.sendError(connId, 'INVALID_NAME', 'Bitte gib einen Namen ein.');
      return;
    }
    const occupant = this.table.state.seats[seatIndex];
    const occupantMeta = occupant ? this.table.players.get(occupant.playerId) ?? null : null;
    // Full public table: an invited guest may also take the chair of somebody who came in through the public list.
    const yielding = occupantMeta && (occupantMeta.isBot || (invited && this.table.chairs.mustYield(occupantMeta))) ? occupantMeta : null;
    if ((occupant && !yielding) || this.table.chairs.claimed.has(seatIndex)) {
      this.table.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon besetzt.');
      return;
    }
    if (held === undefined && this.table.matchmaking.isHeld(seatIndex)) {
      this.table.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
      return;
    }
    const nameKey = nameKeyOf(name);
    for (const m of this.table.players.values()) {
      if (m.isBot) continue; // a bot with this name is renamed once the human sits down
      if (nameKeyOf(m.name) === nameKey) {
        this.table.sendError(connId, 'NAME_TAKEN', 'Dieser Name sitzt schon am Tisch.');
        return;
      }
    }
    const reservation = this.table.chairs.promised.get(seatIndex);
    if (reservation && reservation.connId !== connId) {
      this.table.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
      return;
    }
    if (occupant && yielding) {
      if (this.table.isParticipant(occupant)) {
        // The bot holds cards in the running hand: reserve the seat, take it over right after the hand.
        this.table.chairs.promise(connId, seatIndex, { ...msg, seatIndex, name });
        return;
      }
      this.table.chairs.promised.delete(seatIndex);
      // Between hands (or not dealt in): make room at once.
      if (yielding.isBot) this.table.bots.remove(yielding);
      else await this.table.chairs.yield(yielding);
    }

    // 2) Returning player (same identity, same socket, or same name in this room session):
    //    re-sits with the stack they cashed out — never with a fresh buy-in.
    let returning: DepartedPlayer | null = null;
    let keepToken = false;
    // Competitive: every session is a fresh buy-in from the bankroll (no stack memory between sessions).
    if (!competitive && msg.playerId && msg.seatToken) {
      const gone = this.departed.get(msg.playerId);
      if (gone && !gone.kicked && safeEqual(gone.seatToken, msg.seatToken)) {
        returning = gone;
        keepToken = true;
      }
    }
    if (!competitive && !returning && conn.lastPlayerId) {
      const gone = this.departed.get(conn.lastPlayerId);
      if (gone && !gone.kicked) {
        returning = gone;
        keepToken = true;
      }
    }
    if (!competitive && !this.table.isPublic() && !returning) returning = this.findDepartedByName(nameKey); // token is rotated below

    const playerId = returning?.playerId ?? preferredPlayerId ?? newPlayerId();
    this.table.chairs.claimed.add(seatIndex);
    let stack = 0;
    let addedBuyIn = 0;
    try {
      if (returning) {
        const carry = returning.cashedOut;
        if (carry > 0) {
          // The cashed-out chips go back on the table (economy: debit what onPlayerCashOut credited).
          const result = await this.table.economy.onPlayerBuyIn({
            playerId,
            roomCode: this.table.roomCode,
            requestedAmount: carry,
            tierId: this.table.state.config.tierId,
          });
          if (!result.approved || result.grantedStack < carry) {
            if (result.approved && result.grantedStack > 0) await this.cashOut(playerId, result.grantedStack);
            this.table.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
            return;
          }
          stack = carry;
        }
        // carry === 0: busted. Sits down with 0 and must go through game:requestRebuy + host approval.
      } else {
        const result = await this.table.economy.onPlayerBuyIn({
          playerId,
          roomCode: this.table.roomCode,
          requestedAmount: compJoin ? compJoin.buyIn : this.table.state.config.startingStack,
          tierId: this.table.state.config.tierId,
        });
        if (!result.approved || result.grantedStack <= 0) {
          this.table.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
          return;
        }
        stack = result.grantedStack;
        addedBuyIn = stack;
      }
    } finally {
      this.table.chairs.claimed.delete(seatIndex);
    }
    if (!this.table.conns.has(connId)) {
      // Socket vanished during the buy-in: hand the chips straight back.
      if (stack > 0) await this.cashOut(playerId, stack);
      return;
    }

    if (returning) this.departed.delete(playerId);
    const meta: PlayerMeta = {
      playerId,
      visitId: newPlayerId(),
      joinedMs: this.table.now(),
      seatToken: returning && keepToken ? returning.seatToken : randomHex(24),
      name,
      seatIndex,
      connIds: new Set(),
      sitOutRequested: false,
      autoFoldPending: false,
      pendingStackGrant: 0,
      lastEmojiTs: returning?.lastEmojiTs ?? Number.NEGATIVE_INFINITY,
      totalBuyIn: (returning?.totalBuyIn ?? 0) + addedBuyIn,
      rebuyCount: returning?.rebuyCount ?? 0,
      leavePending: false,
      kicked: false,
      tomatoCharge: null,
      isBot: false,
      isSimulatedOpponent: false,
      invited,
      comp: compJoin ? this.table.competitive.newTrack(stack, compJoin.strikesInLast24h, compJoin.currentRp) : null,
    };
    this.table.players.set(playerId, meta);
    if (!this.ledgerOrder.has(playerId)) this.ledgerOrder.set(playerId, ++this.ledgerSeq);

    const seat: ServerSeatState = {
      seatIndex,
      playerId,
      name,
      stack,
      currentBet: 0,
      totalCommitted: 0,
      status: 'active',
      isHost: false,
      isConnected: true,
      hasCards: false,
      holeCards: null,
      serverHoleCards: null,
    };
    if (msg.loadout) applyLoadout(seat, msg.loadout);
    seat.status = this.table.idleStatus(seat, meta);
    this.table.state.seats[seatIndex] = seat;
    conn.lastPlayerId = null;
    this.table.connections.bind(connId, meta);
    this.table.send(connId, { type: 'session:auth', playerId, seatToken: meta.seatToken });
    if (stack <= 0) this.table.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr. Frag einen Nachkauf an.');
    this.table.chairs.dropPromisesTo(connId);
    if (held !== undefined) {
      this.table.matchmaking.holds.delete(held);
      this.table.matchmaking.listener?.confirmed(msg.matchReservationId!);
    }
    this.table.arrivals.coolingSeats.delete(seatIndex);
    this.table.bots.renameThoseCalled(nameKey);
    this.table.host.ensure();
    this.table.bots.sync(); // seat freed during the buy-in (or a takeover) is refilled; enables auto-start with bots
    this.table.dealing.scheduleAutoStart();
    this.table.view.broadcast();
    // A newcomer at a table that is already playing (often still waiting for the next deal) gets a greeting now
    // and then. The first person at a fresh table does not: the bots greet with their own arrival instead.
    if (this.table.handCounter > 0 && !returning) this.table.botSocial.inviteReplies(playerId, 'welcome', undefined, 1);
  }

  private findDepartedByName(nameKey: string): DepartedPlayer | null {
    let best: DepartedPlayer | null = null;
    for (const d of this.departed.values()) {
      if (d.isBot) continue;
      if (d.nameKey === nameKey && (!best || d.departedAt >= best.departedAt)) best = d;
    }
    return best;
  }

  async handleLeave(meta: PlayerMeta): Promise<void> {
    if (meta.leavePending) return;
    const seat = this.table.seatOf(meta);
    if (!seat) return;
    if (meta.comp && !meta.isBot) {
      await this.table.competitive.leave(meta, 'leave');
      return;
    }
    if (this.mustStayInHand(seat)) {
      this.leaveAfterHand(meta);
      return;
    }
    const remaining = this.vacate(meta);
    this.table.host.ensure();
    this.table.bots.sync(); // a bot takes the free chair again
    this.table.view.broadcast();
    await this.cashOut(meta.playerId, remaining);
  }

  /**
   * All-in (or the board is already running out): folding would only burn the player's equity. They stay in until
   * the showdown and are vacated + cashed out when the hand is finished.
   */
  leaveAfterHand(meta: PlayerMeta): void {
    meta.leavePending = true;
    meta.sitOutRequested = true;
    meta.autoFoldPending = false;
    this.table.state.pendingRebuys = this.table.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
  }

  /** Live in a hand whose outcome no longer needs a decision from this player. */
  mustStayInHand(seat: ServerSeatState): boolean {
    const hand = this.table.hand;
    if (!hand || hand.phase === 'complete' || !this.table.isLive(seat)) return false;
    return seat.status === 'allin' || hand.phase === 'runout';
  }

  /**
   * Removes the player from the seat (folding a live hand first), moves them to the compact
   * `departed` memory and returns the chips to cash out.
   */
  vacate(meta: PlayerMeta): number {
    const seat = this.table.seatOf(meta);
    if (!seat) return 0;
    const { kicked } = meta;
    this.table.betting.foldOutOfTurn(seat.seatIndex, 'auto');
    const remaining = seat.stack + meta.pendingStackGrant;
    this.table.competitive.clearTimers(meta);
    meta.pendingStackGrant = 0;
    meta.seatIndex = null;
    meta.autoFoldPending = false;
    meta.leavePending = false;
    this.table.state.seats[seat.seatIndex] = null;
    this.table.state.pendingRebuys = this.table.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    if (this.table.host.playerId === meta.playerId) this.table.host.playerId = null;

    this.table.connections.release(meta);
    const reaction = this.table.botSocial.reactions.get(meta.playerId);
    if (reaction) clearTimeout(reaction);
    this.table.botSocial.reactions.delete(meta.playerId);
    this.table.players.delete(meta.playerId);
    if (meta.isBot) this.table.names.release(meta.name);
    // A bot that leaves exactly even (no rebuy, stack == buy-in) is a ledger ghost: it never comes back, so no row
    // and no memory. Otherwise a later bot drawing the same name would show up as a duplicate "Ren" row.
    if (meta.isBot && meta.rebuyCount === 0 && remaining === meta.totalBuyIn) {
      this.ledgerOrder.delete(meta.playerId);
      return remaining;
    }
    this.departed.set(meta.playerId, {
      playerId: meta.playerId,
      seatToken: kicked ? '' : meta.seatToken,
      name: meta.name,
      nameKey: nameKeyOf(meta.name),
      totalBuyIn: meta.totalBuyIn,
      rebuyCount: meta.rebuyCount,
      cashedOut: remaining,
      kicked,
      lastEmojiTs: meta.lastEmojiTs,
      departedAt: this.table.now(),
      isBot: meta.isBot,
    });
    this.pruneDeparted();
    return remaining;
  }

  /** Caps the departed memory: drops net-zero rows without rebuys first, then the oldest. */
  private pruneDeparted(): void {
    while (this.departed.size > LIMITS.maxDepartedPlayers) {
      let victim: DepartedPlayer | null = null;
      for (const d of this.departed.values()) {
        const trivial = d.rebuyCount === 0 && d.cashedOut === d.totalBuyIn;
        if (trivial && (!victim || d.departedAt < victim.departedAt)) victim = d;
      }
      if (!victim) {
        for (const d of this.departed.values()) if (!victim || d.departedAt < victim.departedAt) victim = d;
      }
      if (!victim) return;
      this.departed.delete(victim.playerId);
      this.ledgerOrder.delete(victim.playerId);
    }
  }

  async cashOut(playerId: string, remainingStack: number): Promise<void> {
    // Mixed rooms use opaque IDs, so accounting must rely on the server's role.
    if (this.table.players.get(playerId)?.isBot || this.departed.get(playerId)?.isBot || playerId.startsWith('bot-')) return;
    try {
      await this.table.economy.onPlayerCashOut({
        playerId,
        roomCode: this.table.roomCode,
        remainingStack,
        tierId: this.table.state.config.tierId,
      });
    } catch (err) {
      this.table.logger.error('[pokerTable] onPlayerCashOut failed', err);
    }
  }

  handleSitOut(connId: string, meta: PlayerMeta, sittingOut: boolean): void {
    const seat = this.table.seatOf(meta)!;
    meta.sitOutRequested = sittingOut;
    if (!sittingOut) meta.autoFoldPending = false;
    if (!this.table.isParticipant(seat)) seat.status = this.table.idleStatus(seat, meta);
    if (!sittingOut) {
      if (seat.stack + meta.pendingStackGrant <= 0) {
        this.table.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr. Frag einen Nachkauf an.');
      }
      this.table.dealing.scheduleAutoStart();
    }
  }
}
