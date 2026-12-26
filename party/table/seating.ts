import type { ServerSeatState } from '../../shared/engine/pokerEngine';
import type { ClientMessage, CompetitiveJoinInfo } from '../../shared/types/protocol';
import { randomHex, safeEqual } from '../roomConfig';
import {
  applyLoadout,
  nameKeyOf,
  newCounts,
  newPlayerId,
  sanitizeName,
  type ConnInfo,
  type DepartedPlayer,
  type PlayerMeta,
  type Seated,
} from './model';
import { LIMITS } from './options';
import type { Table } from './table';

type JoinMessage = Extract<ClientMessage, { type: 'seat:join' }>;

interface Chair {
  seatIndex: number;
  name: string;
  /** Public table of a player: came with the invite link. */
  invited: boolean;
  /** Chair held by the matchmaker. */
  held: number | undefined;
  occupant: ServerSeatState | null;
  /** Bot or guest who gives up the chair. */
  yielding: PlayerMeta | null;
  compJoin: CompetitiveJoinInfo | null;
}

/** Sitting down and getting up: buy-in, return with the remembered stack, cash-out, ledger memory. */
export class Seating {
  readonly departed = new Map<string, DepartedPlayer>();
  /** First-buy-in order of every ledger row (keeps the ledger order stable across leave/rejoin). */
  readonly ledgerOrder = new Map<string, number>();
  ledgerSeq = 0;

  constructor(private readonly table: Table) {}

  async handleJoin(
    connId: string,
    conn: ConnInfo,
    msg: JoinMessage,
    /** Reservation id that becomes the playerId of a first-time player (bot-seat takeover after a hand). */
    preferredPlayerId?: string
  ) {
    if (!(await this.mayJoin(connId, conn, msg)) || this.isBackAlready(connId, conn, msg)) return;
    const chair = this.chooseChair(connId, conn, msg, preferredPlayerId);
    if (!chair) return;
    const { seatIndex, name, occupant, yielding, compJoin } = chair;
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

    // Competitive: RP and early leaves come from the account, never from the browser.
    const account = compJoin && conn.account !== 'unreachable' ? conn.account : null;
    // Competitive: every session is a fresh buy-in from the bankroll (no stack memory between sessions).
    const { returning, keepToken } = compJoin ? { returning: null, keepToken: false } : this.findReturning(conn, msg, nameKeyOf(name));
    const playerId = returning?.playerId ?? preferredPlayerId ?? newPlayerId();
    this.table.chairs.claimed.add(seatIndex);
    let bought: { stack: number; addedBuyIn: number } | null;
    try {
      bought = await this.buyIn(connId, playerId, returning, compJoin?.buyIn ?? this.table.state.config.startingStack);
    } finally {
      this.table.chairs.claimed.delete(seatIndex);
    }
    if (!bought) return;
    const { stack, addedBuyIn } = bought;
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
      invited: chair.invited,
      comp: compJoin
        ? this.table.competitive.newTrack(stack, account ? account.leaves.length : compJoin.strikesInLast24h, account ? account.rp : compJoin.currentRp)
        : null,
      accountId: account?.id ?? null,
      ...newCounts(),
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
    if (msg.loadout) applyLoadout(seat, msg.loadout, conn);
    seat.status = this.table.idleStatus(seat, meta);
    this.table.state.seats[seatIndex] = seat;
    conn.lastPlayerId = null;
    this.table.connections.bind(connId, meta);
    this.table.send(connId, { type: 'session:auth', playerId, seatToken: meta.seatToken });
    if (stack <= 0) this.table.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr. Frag einen Nachkauf an.');
    this.table.chairs.dropPromisesTo(connId);
    if (chair.held !== undefined) {
      this.table.matchmaking.holds.delete(chair.held);
      this.table.matchmaking.listener?.confirmed(msg.matchReservationId!);
    }
    this.table.arrivals.coolingSeats.delete(seatIndex);
    this.table.bots.renameThoseCalled(nameKeyOf(name));
    this.table.host.ensure();
    this.table.bots.sync(); // seat freed during the buy-in (or a takeover) is refilled; enables auto-start with bots
    this.table.dealing.scheduleAutoStart();
    this.table.view.broadcast();
    // A newcomer at a table that is already playing (often still waiting for the next deal) gets a greeting now
    // and then. The first person at a fresh table does not: the bots greet with their own arrival instead.
    if (this.table.handCounter > 0 && !returning) this.table.botSocial.inviteReplies(playerId, 'welcome', undefined, 1);
  }

  /** Password rooms: a valid seat token or the correct password authorizes this socket. */
  private async mayJoin(connId: string, conn: ConnInfo, msg: JoinMessage): Promise<boolean> {
    if (conn.authorized) return true;
    const tokenOk = Boolean(msg.playerId && msg.seatToken && this.table.connections.tokenMatches(msg.playerId, msg.seatToken));
    if (!tokenOk && !(await this.table.connections.checkPassword(connId, msg.password))) return false;
    if (!this.table.conns.has(connId)) return false;
    conn.authorized = true;
    this.table.view.broadcast(); // first state:sync for this socket, even if the join fails below
    return true;
  }

  /** Whoever still sits here only gets the socket back (playerId + seatToken); nobody sits down twice. */
  private isBackAlready(connId: string, conn: ConnInfo, msg: JoinMessage): boolean {
    const own = conn.playerId ? this.table.players.get(conn.playerId) : undefined;
    const known = msg.playerId && msg.seatToken ? this.table.players.get(msg.playerId) : undefined;
    if (known && safeEqual(known.seatToken, msg.seatToken!)) {
      if (own && own !== known) {
        this.table.sendError(connId, 'ALREADY_SEATED', 'Diese Verbindung sitzt bereits am Tisch.');
        return true;
      }
      this.table.connections.bind(connId, known);
      const seat = this.table.seatOf(known);
      if (seat && msg.loadout) applyLoadout(seat, msg.loadout, conn);
      this.table.send(connId, { type: 'session:auth', playerId: known.playerId, seatToken: known.seatToken });
      this.table.view.broadcast();
      return true;
    }
    if (own) this.table.sendError(connId, 'ALREADY_SEATED', 'Du sitzt bereits am Tisch.');
    return Boolean(own);
  }

  /** The chair this player gets and who has to make room for it. Null: refused, and the player knows why. */
  private chooseChair(connId: string, conn: ConnInfo, msg: JoinMessage, preferredPlayerId: string | undefined): Chair | null {
    const refuse = (code: string, message: string) => {
      this.table.sendError(connId, code, message);
      return null;
    };
    const { chairs, matchmaking, tournament } = this.table;
    if (tournament.hasBegun()) {
      return refuse('TOURNAMENT_BEGUN', tournament.isOver() ? 'Das Turnier ist vorbei.' : 'Das Turnier läuft schon. Du kannst zuschauen.');
    }
    const tier = this.table.competitiveTier();
    if (tier) {
      if (!msg.competitive) return refuse('COMPETITIVE_JOIN_REQUIRED', 'Competitive-Tische startest du aus der Competitive-Lobby.');
      if (msg.competitive.buyIn < tier.minBuyIn || msg.competitive.buyIn > tier.maxBuyIn) {
        return refuse('BUYIN_OUT_OF_RANGE', `Buy-In zwischen ${tier.minBuyIn.toLocaleString('de-DE')} und ${tier.maxBuyIn.toLocaleString('de-DE')} Chips.`);
      }
      if (this.table.seasonBook) {
        const { account } = conn;
        if (account === 'unreachable') return refuse('ACCOUNT_UNREACHABLE', 'Dein Konto antwortet gerade nicht. Versuch es gleich noch einmal.');
        if (!account) return refuse('ACCOUNT_REQUIRED', 'Für Competitive brauchst du ein Konto.');
        if (account.rp < tier.unlockRp) return refuse('TIER_LOCKED', `${tier.name} ist ab ${tier.unlockRp.toLocaleString('de-DE')} RP freigeschaltet.`);
        if (this.table.challenges.isSeated(account.id)) return refuse('ACCOUNT_SEATED', 'Dein Konto sitzt schon an diesem Tisch.');
      }
      // Friends who look on know the code of the table. A chair comes from the matchmaker alone.
      if ((matchmaking.listener || this.table.codePool) && !msg.matchReservationId) return refuse('COMPETITIVE_JOIN_REQUIRED', 'Einen Platz bekommst du über Competitive in der Lobby.');
    }
    // The chair the matchmaker held for this person.
    const held = msg.matchReservationId
      ? [...matchmaking.holds].find(([i, h]) => h.reservationId === msg.matchReservationId && matchmaking.isHeld(i))?.[0]
      : undefined;
    if (msg.matchReservationId && held === undefined) {
      return refuse('RESERVATION_EXPIRED', 'Deine Platzreservierung ist abgelaufen. Bitte such erneut.');
    }
    const invited = this.table.isOpenTable() && conn.invited;
    const seatIndex = this.seatFor(connId, msg, held, invited, preferredPlayerId !== undefined);
    if (seatIndex < 0 && this.table.isPublic()) return refuse('TABLE_FULL', 'Gerade ist kein Platz frei. Du schaust weiter zu.');
    if (seatIndex < 0 && tier) return refuse('TABLE_FULL', 'Dieser Competitive-Tisch ist voll.');
    if (seatIndex < 0 || seatIndex >= this.table.state.config.maxSeats) return refuse('INVALID_SEAT', 'Diesen Platz gibt es nicht.');
    const name = sanitizeName(msg.name);
    if (!name) return refuse('INVALID_NAME', 'Bitte gib einen Namen ein.');

    const occupant = this.table.state.seats[seatIndex];
    const occupantMeta = occupant ? this.table.players.get(occupant.playerId) ?? null : null;
    // Full public table: an invited guest may also take the chair of somebody who came in through the public list.
    const yielding = occupantMeta && (chairs.givesWay(occupantMeta) || (invited && chairs.mustYield(occupantMeta))) ? occupantMeta : null;
    if ((occupant && !yielding) || chairs.claimed.has(seatIndex)) return refuse('SEAT_TAKEN', 'Dieser Platz ist schon besetzt.');
    if (held === undefined && matchmaking.isHeld(seatIndex)) return refuse('SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
    // A bot with this name is renamed once the player sits down.
    if ([...this.table.players.values()].some((m) => (!m.isBot || m.companion) && nameKeyOf(m.name) === nameKeyOf(name))) {
      return refuse('NAME_TAKEN', 'Dieser Name sitzt schon am Tisch.');
    }
    const promised = chairs.promised.get(seatIndex);
    if (promised && promised.connId !== connId) return refuse('SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
    return { seatIndex, name, invited, held, occupant, yielding, compJoin: tier ? msg.competitive! : null };
  }

  /** Only a private table lets its players pick the chair themselves. -1: none is free. */
  private seatFor(connId: string, { seatIndex: wanted, anySeat }: JoinMessage, held: number | undefined, invited: boolean, takesOver: boolean): number {
    if (this.table.isPublic()) {
      return takesOver && !this.table.isOpenTable() ? wanted : this.table.chairs.forPublicGuest(connId, invited, wanted, takesOver);
    }
    if (held !== undefined) return held;
    if (this.table.isCompetitive()) return this.table.chairs.forCompetitivePlayer(wanted);
    return anySeat ? this.table.chairs.freeOr(wanted) : wanted;
  }

  /**
   * Somebody who sat here before (same identity, same socket, or in private rounds the same name) sits down again with
   * the stack they cashed out, never with a fresh buy-in. Found by name alone, they get a new seat token.
   */
  private findReturning(conn: ConnInfo, msg: JoinMessage, nameKey: string): { returning: DepartedPlayer | null; keepToken: boolean } {
    const byToken = msg.playerId && msg.seatToken ? this.departed.get(msg.playerId) : undefined;
    if (byToken && !byToken.kicked && safeEqual(byToken.seatToken, msg.seatToken!)) return { returning: byToken, keepToken: true };
    const bySocket = conn.lastPlayerId ? this.departed.get(conn.lastPlayerId) : undefined;
    if (bySocket && !bySocket.kicked) return { returning: bySocket, keepToken: true };
    return { returning: this.table.isPublic() ? null : this.findDepartedByName(nameKey), keepToken: false };
  }

  /** The stack to sit down with. Null: refused, and the player knows why. */
  private async buyIn(connId: string, playerId: string, returning: DepartedPlayer | null, fresh: number): Promise<{ stack: number; addedBuyIn: number } | null> {
    // Busted before: sits down with 0 and must go through game:requestRebuy + host approval.
    if (returning && returning.cashedOut <= 0) return { stack: 0, addedBuyIn: 0 };
    // Cashed-out chips go back on the table (economy: debit what onPlayerCashOut credited).
    const requestedAmount = returning ? returning.cashedOut : fresh;
    const result = await this.table.economy.onPlayerBuyIn({
      playerId,
      roomCode: this.table.roomCode,
      requestedAmount,
      tierId: this.table.state.config.tierId,
    });
    if (!result.approved || result.grantedStack < (returning ? requestedAmount : 1)) {
      if (returning && result.approved && result.grantedStack > 0) await this.cashOut(playerId, result.grantedStack);
      this.table.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
      return null;
    }
    return returning ? { stack: requestedAmount, addedBuyIn: 0 } : { stack: result.grantedStack, addedBuyIn: result.grantedStack };
  }

  private findDepartedByName(nameKey: string): DepartedPlayer | null {
    let best: DepartedPlayer | null = null;
    for (const d of this.departed.values()) {
      if (d.isBot) continue;
      if (d.nameKey === nameKey && (!best || d.departedAt >= best.departedAt)) best = d;
    }
    return best;
  }

  /** Who sits there, for the player window. Null: nobody any more. */
  whoIs(playerId: string): Seated | null {
    const meta = this.table.players.get(playerId);
    if (!meta) return null;
    const { name, accountId } = meta;
    const here = { ...meta.visit };
    if (accountId) return { kind: 'account', accountId, name, here };
    if (meta.isBot) return { kind: 'simulated', name, rpFloor: this.table.competitiveTier()?.unlockRp ?? null, here };
    return { kind: 'guest', name, here };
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
    this.table.challenges.leave(meta);
    this.table.rivals.leave(meta);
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
      this.table.tournament.left(meta.playerId);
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
      companion: meta.companion,
    });
    this.pruneDeparted();
    this.table.tournament.left(meta.playerId);
    this.table.betting.reviewIntroClock();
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
    if (this.table.players.get(playerId)?.isBot || this.departed.get(playerId)?.isBot) return;
    try {
      await this.table.economy.onPlayerCashOut({
        playerId,
        roomCode: this.table.roomCode,
        remainingStack,
        tierId: this.table.state.config.tierId,
      });
    } catch (err) {
      this.table.logger.error('[table] onPlayerCashOut failed', err);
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
