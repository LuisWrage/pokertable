import { hashPassword, normalizePassword, parseSetupFromQuery, safeEqual } from '../roomConfig';
import type { ConnInfo, PlayerMeta, RateState } from './model';
import { CLOSE_CODES, LIMITS, type TableAccount } from './options';
import type { Table } from './table';

/** The sockets of a room: who may watch, who belongs to which seat, how much one of them may send. */
export class Connections {
  private passwordGuesses = { left: LIMITS.roomPasswordGuesses as number, since: 0 };
  private readonly rates = new Map<string, RateState>();

  constructor(private readonly table: Table) {}

  /**
   * A WebSocket connected. `params` = URL query: create params (creator), `pid`+`token`
   * (reconnect) and/or `pw` (room password, required to watch a password-protected room). `account`: who is signed in
   * there, as the worker found out from the session cookie.
   */
  open(connId: string, params: Record<string, string | undefined> = {}, account: TableAccount | 'unreachable' | null = null): Promise<void> {
    this.rateOf(connId);
    return this.table.enqueue(async () => {
      const pid = params.pid ?? params.playerId;
      const token = params.token ?? params.seatToken;
      if (this.table.conns.size >= LIMITS.maxConnections && !this.closeOldestWaiting() && !(pid && token && this.seatedTokenMatches(pid, token))) {
        this.table.sendError(connId, 'ROOM_FULL', 'Dieser Tisch hat zu viele Verbindungen.');
        this.table.closeConn(connId, CLOSE_CODES.tryAgainLater, 'room full');
        return;
      }
      const conn: ConnInfo = {
        playerId: null,
        lastPlayerId: null,
        authorized: false,
        wrongPasswords: 0,
        invited: false,
        creator: this.table.setup.isCreator(params.creator),
        lastEmojiTs: Number.NEGATIVE_INFINITY,
        account,
      };
      this.table.conns.set(connId, conn);

      const setup = parseSetupFromQuery(params);
      if (setup && (await this.table.setup.apply(setup, connId))) {
        conn.creator = true;
        this.table.bots.sync();
        // The room only now knows that it is public: lease the first regular names before the first guest arrives.
        if (this.table.isOpenTable()) void this.table.names.prepare();
      }
      conn.invited = this.table.isOpenTable() && (conn.creator || this.table.setup.bringsInvite(params.inv));
      if (!this.table.setup.passwordHash || conn.creator) conn.authorized = true;

      if (pid && token) {
        const meta = this.table.players.get(pid);
        const gone = this.table.seating.departed.get(pid);
        if (meta && safeEqual(meta.seatToken, token)) {
          conn.authorized = true;
          this.bind(connId, meta);
          this.table.send(connId, { type: 'session:auth', playerId: meta.playerId, seatToken: meta.seatToken });
        } else if (gone && !gone.kicked && safeEqual(gone.seatToken, token)) {
          conn.authorized = true; // left earlier with a valid identity: may watch and re-sit
          conn.lastPlayerId = gone.playerId;
          // Competitive: a session settled while this player was away (90 s disconnect, AFK kick) is handed over now.
          if (gone.settlement) this.table.send(connId, { type: 'competitive:sessionSettled', settlement: gone.settlement });
        } else if ((!meta && !gone) || meta?.kicked || gone?.kicked) {
          this.table.sendError(connId, 'SESSION_EXPIRED', 'Deine Sitzung ist abgelaufen. Bitte setz dich neu hin.');
        } else if (meta) {
          this.table.sendError(connId, 'INVALID_SEAT_TOKEN', 'Ungültiger Sitz-Schlüssel.');
        }
      }

      if (!conn.authorized) {
        const pw = params.pw ?? params.password;
        if (!(await this.checkPassword(connId, pw))) return; // error sent; no state for this socket
        conn.authorized = true;
      }
      if (this.table.isPublic()) {
        this.table.chairs.releaseAbsent();
        this.table.bots.sync();
      }
      if (this.table.autoDeal) this.table.dealing.scheduleAutoStart();
      this.table.view.broadcast();
    });
  }

  /** A WebSocket closed or errored. */
  close(connId: string): Promise<void> {
    this.rates.delete(connId);
    return this.table.enqueue(() => {
      const info = this.table.conns.get(connId);
      this.table.conns.delete(connId);
      this.table.view.synced.delete(connId);
      this.table.chairs.dropPromisesTo(connId);
      if (this.table.isPublic() && !this.table.hasAudience()) this.table.arrivals.cancel();
      if (this.table.names.client && !this.table.hasAudience()) this.table.names.scheduleIdleCheck();
      if (info?.playerId) {
        const meta = this.table.players.get(info.playerId);
        if (meta) {
          meta.connIds.delete(connId);
          if (meta.connIds.size === 0) this.onPlayerWentAway(meta);
        }
      }
      if (this.table.isPublic()) { this.table.chairs.releaseAbsent(); this.table.arrivals.schedule(); }
      this.table.host.ensure();
      this.table.view.broadcast();
    });
  }

  private rateOf(connId: string): RateState {
    let r = this.rates.get(connId);
    if (!r) {
      const t = this.table.now();
      r = { tokens: LIMITS.msgBurst, lastRefill: t, windowStart: t, dropped: 0, closed: false };
      this.rates.set(connId, r);
    }
    return r;
  }

  /** Token bucket (20/s, burst 40). Excess frames are dropped; sustained abuse closes the socket. */
  takeToken(connId: string): boolean {
    const r = this.rateOf(connId);
    if (r.closed) return false;
    const t = this.table.now();
    if (t > r.lastRefill) {
      r.tokens = Math.min(LIMITS.msgBurst, r.tokens + ((t - r.lastRefill) / 1000) * LIMITS.msgRefillPerSec);
      r.lastRefill = t;
    }
    if (r.tokens >= 1) {
      r.tokens -= 1;
      return true;
    }
    if (t - r.windowStart > LIMITS.abuseWindowMs) {
      r.windowStart = t;
      r.dropped = 0;
    }
    r.dropped += 1;
    if (r.dropped === 1) {
      this.table.sendError(connId, 'RATE_LIMITED', 'Zu viele Nachrichten auf einmal. Bitte warte kurz.');
    }
    if (r.dropped > LIMITS.maxDroppedPerWindow) {
      r.closed = true;
      this.table.closeConn(connId, CLOSE_CODES.policyViolation, 'flood');
    }
    return false;
  }

  /** Password check for an unauthorized socket. Sends PASSWORD_REQUIRED / WRONG_PASSWORD on failure. */
  async checkPassword(connId: string, candidate: string | undefined): Promise<boolean> {
    if (!this.table.setup.passwordHash) return true;
    const pw = normalizePassword(candidate);
    if (!pw) {
      this.table.sendError(connId, 'PASSWORD_REQUIRED', 'Dieser Tisch ist passwortgeschützt.');
      return false;
    }
    if (this.refillPasswordGuesses() < 1) {
      this.table.sendError(connId, 'PASSWORD_LOCKED', 'Zu viele falsche Passwörter. Bitte warte kurz.');
      return false;
    }
    if (safeEqual(await hashPassword(this.table.roomCode, pw), this.table.setup.passwordHash)) return true;
    this.passwordGuesses.left -= 1;
    this.table.sendError(connId, 'WRONG_PASSWORD', 'Falsches Passwort.');
    const conn = this.table.conns.get(connId);
    if (conn) {
      conn.wrongPasswords += 1;
      if (conn.wrongPasswords >= LIMITS.maxWrongPasswords) {
        this.table.closeConn(connId, CLOSE_CODES.policyViolation, 'too many wrong passwords');
      }
    }
    return false;
  }

  /** Wrong passwords left for the whole room right now (refills over time). */
  private refillPasswordGuesses(): number {
    const t = this.table.now();
    const refilled = Math.floor((t - this.passwordGuesses.since) / LIMITS.passwordGuessRefillMs);
    if (refilled > 0) {
      this.passwordGuesses = {
        left: Math.min(LIMITS.roomPasswordGuesses, this.passwordGuesses.left + refilled),
        since: this.passwordGuesses.since + refilled * LIMITS.passwordGuessRefillMs,
      };
    }
    return this.passwordGuesses.left;
  }

  /** In a full room the oldest socket still waiting at the password makes room. False if there is none. */
  private closeOldestWaiting(): boolean {
    for (const [connId, info] of this.table.conns) {
      if (info.authorized) continue;
      this.table.conns.delete(connId);
      this.rates.delete(connId);
      this.table.closeConn(connId, CLOSE_CODES.madeRoom, 'made room');
      return true;
    }
    return false;
  }

  private seatedTokenMatches(playerId: string, token: string): boolean {
    const meta = this.table.players.get(playerId);
    return Boolean(meta && safeEqual(meta.seatToken, token));
  }

  tokenMatches(playerId: string, token: string): boolean {
    if (this.seatedTokenMatches(playerId, token)) return true;
    const gone = this.table.seating.departed.get(playerId);
    return Boolean(gone && !gone.kicked && safeEqual(gone.seatToken, token));
  }

  bind(connId: string, meta: PlayerMeta): void {
    const conn = this.table.conns.get(connId);
    if (!conn) return;
    if (conn.playerId && conn.playerId !== meta.playerId) {
      const prev = this.table.players.get(conn.playerId);
      prev?.connIds.delete(connId);
      if (prev && prev.connIds.size === 0) this.onPlayerWentAway(prev);
    }
    conn.playerId = meta.playerId;
    conn.authorized = true;
    if (conn.invited) meta.invited = true;
    // A Competitive session belongs to the account that sat down, whoever signs in on this browser meanwhile.
    if (!meta.comp) meta.accountId = this.table.challenges.accountFor(conn, meta);
    const wasAway = meta.connIds.size === 0;
    meta.connIds.add(connId);
    // Competitive: back within the 90 s reconnect window — the seat was kept, no penalty.
    if (meta.comp?.disconnectTimer) {
      clearTimeout(meta.comp.disconnectTimer);
      meta.comp.disconnectTimer = null;
    }
    // Reconnect / second tab: hand the still valid tomato to this socket too.
    if (meta.tomatoCharge && meta.tomatoCharge.expiresAt > this.table.now()) {
      const { handId, expiresAt } = meta.tomatoCharge;
      this.table.send(connId, { type: 'table:tomatoCharge', charge: { handId, expiresAt, remainingMs: expiresAt - this.table.now() } });
    }
    const seat = this.table.seatOf(meta);
    if (seat) {
      seat.isConnected = true;
      if (wasAway && (this.table.isCompetitive() || this.table.arrivals.coolingSeats.size)) this.table.arrivals.schedule();
      if (wasAway && !this.table.isParticipant(seat)) {
        seat.status = this.table.idleStatus(seat, meta);
        this.table.dealing.scheduleAutoStart();
      }
    }
    if (conn.creator) this.table.host.ensure();
    this.table.betting.reviewIntroClock();
  }

  private onPlayerWentAway(meta: PlayerMeta): void {
    const seat = this.table.seatOf(meta);
    if (!seat) return;
    seat.isConnected = false;
    // During a hand the hand-status (active/folded/allin) must stay intact — the turn timer
    // will check/fold for them and they can resume via playerId + seatToken.
    if (!this.table.isParticipant(seat)) seat.status = 'away';
    if (meta.comp && !meta.isBot && !meta.comp.disconnectTimer) {
      // Competitive: the seat stays reserved for 90 s; whoever does not come back is settled as a leave.
      const playerId = meta.playerId;
      meta.comp.disconnectTimer = setTimeout(() => {
        void this.table.enqueue(() => this.table.competitive.onReconnectGraceOver(playerId));
      }, this.table.timings.reconnectGraceMs);
    }
    this.table.betting.reviewIntroClock();
  }

  /** The player's sockets go on as spectators; only a player who left on their own is recognised again. */
  release(meta: PlayerMeta): void {
    for (const cid of meta.connIds) {
      const c = this.table.conns.get(cid);
      if (!c) continue;
      c.playerId = null;
      c.lastPlayerId = meta.kicked ? null : meta.playerId;
    }
    meta.connIds.clear();
  }
}
