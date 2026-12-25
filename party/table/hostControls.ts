import type { ServerSeatState } from '../../shared/engine/pokerEngine';
import type { PlayerMeta } from './model';
import type { Table } from './table';

/** The host of a private table and what they may do: pause, blinds, sit out, remove, approve rebuys. */
export class HostControls {
  playerId: string | null = null;
  /** The table's creator was host once. From then on they are a player like everybody else. */
  private creatorServed = false;

  constructor(private readonly table: Table) {}

  ensure(): void {
    const all = this.table.state.seats.filter((s): s is ServerSeatState => s !== null);
    for (const s of all) s.isHost = false;
    if (this.table.isCompetitive() || this.table.publicCasual) {
      this.playerId = null; // competitive tables have no host: the rules are fixed
      return;
    }
    // A bot is never the host, and at a public table neither is a stranger from the public list.
    const seated = all.filter((s) => {
      const m = this.table.players.get(s.playerId);
      return !m?.isBot && (!this.table.isOpenTable() || m?.invited);
    });
    const creators = this.creatorServed ? [] : [...this.table.conns.values()].filter((c) => c.creator);
    const creatorSeat = seated.find((s) => creators.some((c) => c.playerId === s.playerId));
    if (creatorSeat) this.creatorServed = true;
    // Nobody is host while the creator is here and still stands. Without them it is the first seat clockwise.
    const host = creatorSeat ?? seated.find((s) => s.playerId === this.playerId) ?? (creators.length ? null : seated[0] ?? null);
    this.playerId = host?.playerId ?? null;
    for (const s of seated) s.isHost = s.playerId === this.playerId;
  }

  handlePause(paused: boolean): void {
    if (this.table.state.settlementError || this.table.state.isPaused === paused) return;
    this.table.state.isPaused = paused;
    if (paused) {
      this.table.botSocial.cancelAll();
      this.table.betting.clearTurnTimer();
      this.table.dealing.clearAutoStartTimer();
      this.table.clock.freeze();
      this.table.state.turnDeadlineTs = null;
      if (this.table.hand?.phase === 'complete') this.table.state.nextHandAt = null;
    } else {
      if (this.table.hand?.phase === 'betting' && this.table.state.activeSeatIndex !== null) this.table.betting.startTurnTimer();
      this.table.clock.resume();
      if (this.table.arrivals.coolingSeats.size || this.table.isOpenTable()) this.table.arrivals.schedule();
      if (this.table.hand?.phase === 'complete' && this.table.clock.task) this.table.state.nextHandAt = this.table.clock.task.dueAt;
      this.table.dealing.scheduleAutoStart();
    }
    this.table.threeCards.followPause();
    this.table.runTwice.followPause();
    this.table.tournament.followPause();
  }

  handleStartHand(connId: string): void {
    if (this.table.hand) {
      this.table.sendError(connId, 'HAND_IN_PROGRESS', 'Es läuft bereits eine Hand.');
      return;
    }
    if (this.table.tournament.isOver()) {
      this.table.sendError(connId, 'TOURNAMENT_BEGUN', 'Das Turnier ist vorbei. Eröffne die nächste Runde.');
      return;
    }
    if (this.table.state.isPaused) {
      this.table.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    this.table.autoDeal = true;
    if (!this.table.dealing.start()) {
      this.table.sendError(connId, 'NOT_ENOUGH_PLAYERS', 'Mindestens zwei spielbereite Spieler nötig.');
    }
  }

  handleUpdateBlinds(connId: string, smallBlind: number, bigBlind: number): void {
    if (this.table.tournament.isOn()) {
      this.table.sendError(connId, 'TOURNAMENT_RULES', 'Im Turnier steigen die Blinds von allein.');
      return;
    }
    if (smallBlind < 1 || bigBlind < smallBlind || bigBlind > 2_000_000) {
      this.table.sendError(connId, 'INVALID_BLINDS', 'Ungültige Blinds (SB ≥ 1, BB ≥ SB).');
      return;
    }
    if (this.table.hand) {
      this.table.setup.pendingBlinds = { smallBlind, bigBlind }; // takes effect with the next hand
    } else {
      this.table.setup.pendingBlinds = null;
      this.table.setup.change({ smallBlind, bigBlind });
    }
  }

  handleForceSitOut(connId: string, playerId: string): void {
    const meta = this.table.players.get(playerId);
    const seat = meta ? this.table.seatOf(meta) : null;
    if (!meta || !seat) {
      this.table.sendError(connId, 'UNKNOWN_PLAYER', 'Spieler nicht am Tisch.');
      return;
    }
    meta.sitOutRequested = true;
    // A simulated guest who is told to sit out gets up instead of blocking the chair.
    if (meta.isBot && (meta.companion || this.table.isOpenTable())) {
      if (this.table.isParticipant(seat)) meta.leavePending = true;
      else {
        this.table.bots.retire(meta);
        this.table.bots.sync();
        return;
      }
    }
    if (this.table.isLive(seat) && (this.table.hand?.phase === 'betting' || this.table.hand?.phase === 'discard')) {
      if (this.table.state.activeSeatIndex === seat.seatIndex) {
        this.table.betting.apply(seat.seatIndex, 'fold', undefined, 'auto');
      } else if (seat.status === 'active') {
        meta.autoFoldPending = true;
      }
    } else if (!this.table.isParticipant(seat)) {
      seat.status = this.table.idleStatus(seat, meta);
    }
  }

  async handleKick(connId: string, host: PlayerMeta, playerId: string): Promise<void> {
    const meta = this.table.players.get(playerId);
    if (!meta || meta.seatIndex === null) {
      this.table.sendError(connId, 'UNKNOWN_PLAYER', 'Spieler nicht am Tisch.');
      return;
    }
    if (meta === host) {
      this.table.sendError(connId, 'CANNOT_KICK_SELF', 'Du kannst dich nicht selbst entfernen.');
      return;
    }
    for (const cid of meta.connIds) this.table.sendError(cid, 'KICKED', 'Du wurdest vom Host vom Tisch entfernt.');
    // Kicked: token invalidated, sockets stay connected as spectators only. Re-sitting under
    // the same name restores the cashed-out stack (no fresh buy-in).
    meta.kicked = true;
    meta.seatToken = '';
    const seat = this.table.seatOf(meta)!;
    if (this.table.seating.mustStayInHand(seat)) {
      // The host decides who sits here, not who wins this pot.
      this.table.connections.release(meta);
      this.table.seating.leaveAfterHand(meta);
      return;
    }
    const remaining = this.table.seating.vacate(meta);
    this.ensure();
    this.table.bots.sync();
    this.table.view.broadcast();
    if (!meta.isBot) await this.table.seating.cashOut(meta.playerId, remaining);
  }

  handleRequestRebuy(connId: string, meta: PlayerMeta, amount: number): void {
    if (this.table.tournament.isOn()) {
      this.table.sendError(connId, 'TOURNAMENT_RULES', 'Im Turnier gibt es keinen Nachkauf.');
      return;
    }
    const max = this.table.state.config.startingStack * 10;
    if (amount < 1 || amount > max) {
      this.table.sendError(connId, 'INVALID_AMOUNT', `Der Nachkauf muss zwischen 1 und ${max.toLocaleString('de-DE')} liegen.`);
      return;
    }
    this.askForChips(meta, amount);
  }

  askForChips(meta: PlayerMeta, amount: number): void {
    const rest = this.table.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    this.table.state.pendingRebuys = [...rest, { playerId: meta.playerId, name: meta.name, amount }];
  }

  async handleApproveRebuy(connId: string, playerId: string, approved: boolean): Promise<void> {
    const req = this.table.state.pendingRebuys.find((r) => r.playerId === playerId);
    if (!req) {
      this.table.sendError(connId, 'NO_PENDING_REBUY', 'Keine offene Nachkauf-Anfrage.');
      return;
    }
    this.table.state.pendingRebuys = this.table.state.pendingRebuys.filter((r) => r !== req);
    const meta = this.table.players.get(playerId);
    if (!approved || !meta || meta.seatIndex === null) return;

    const result = await this.table.economy.onPlayerBuyIn({
      playerId,
      roomCode: this.table.roomCode,
      requestedAmount: req.amount,
      tierId: this.table.state.config.tierId,
    });
    if (!result.approved || result.grantedStack <= 0) {
      this.table.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Nachkauf abgelehnt.');
      return;
    }
    const seat = this.table.seatOf(meta);
    if (!seat) {
      await this.table.seating.cashOut(playerId, result.grantedStack); // left while the economy call was pending
      return;
    }
    meta.totalBuyIn += result.grantedStack;
    meta.rebuyCount += 1;
    if (this.table.isParticipant(seat) && this.table.hand?.phase !== 'complete') {
      meta.pendingStackGrant += result.grantedStack; // never add chips to a live hand
    } else {
      seat.stack += result.grantedStack;
      if (!this.table.isParticipant(seat)) seat.status = this.table.idleStatus(seat, meta);
      this.table.dealing.scheduleAutoStart();
    }
  }

  /** Strangers at a public table keep the pause they know. */
  handleSetPace(fast: boolean): void {
    if (this.table.isPublic()) return;
    this.table.setup.change({ fastPace: fast || undefined });
  }

  handleSetFillBots(enabled: boolean): void {
    if (this.table.state.config.fillEmptySeatsWithBots === enabled) return;
    this.table.setup.change({ fillEmptySeatsWithBots: enabled });
    this.table.bots.sync();
  }
}
