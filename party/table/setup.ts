import type { RoomConfig } from '../../shared/types/protocol';
import {
  buildRoomConfig,
  hashPassword,
  normalizeInviteKey,
  normalizePassword,
  safeEqual,
  type RoomSetupInput,
} from '../roomConfig';
import type { RoomInfo } from './options';
import type { Table } from './table';

/** The rules of this table: set once by its creator, changed by the host, kept across a server restart. */
export class RoomSetup {
  passwordHash: string | null = null;
  configured = false;
  /** Public table of a player: key of the invite link. Server-only, never part of the state. */
  inviteKey: string | null = null;
  /** Secret of the browser that made this table. Server-only, never part of the state. */
  creatorKey: string | null = null;
  pendingBlinds: { smallBlind: number; bigBlind: number } | null = null;

  constructor(private readonly table: Table) {}

  /** From outside, before anybody connected. False when the table already has rules or somebody sits there. */
  configure(setup: RoomSetupInput): Promise<boolean> {
    let ok = false;
    return this.table.enqueue(async () => {
      ok = await this.apply(setup, null);
      if (ok) {
        this.table.bots.sync();
        this.table.view.broadcast();
      }
    }).then(() => ok);
  }

  info(): RoomInfo {
    const { config, seats } = this.table.state;
    return {
      roomCode: this.table.roomCode,
      configured: this.configured,
      hasPassword: this.passwordHash !== null,
      mode: config.mode,
      maxSeats: config.maxSeats,
      seatsTaken: seats.filter(Boolean).length,
      smallBlind: config.smallBlind,
      bigBlind: config.bigBlind,
      startingStack: config.startingStack,
      turnTimerSec: config.turnTimerSec,
      handInProgress: this.table.hand !== null,
      tournament: !config.tournament ? null : this.table.tournament.hasBegun() ? 'begun' : 'open',
      host: this.passwordHash === null && !this.table.isPublic() && !this.table.isCompetitive() ? this.table.players.get(this.table.host.playerId ?? '')?.name ?? null : null,
    };
  }

  async apply(setup: RoomSetupInput, creatorConnId: string | null): Promise<boolean> {
    if (this.configured) return false;
    if (this.table.state.seats.some(Boolean) || this.table.chairs.claimed.size > 0 || this.table.hand) return false;
    const config = buildRoomConfig(this.table.roomCode, setup);
    const open = config.visibility === 'public';
    const pw = open ? null : normalizePassword(setup.password); // a public table is open to everyone
    this.inviteKey = open ? setup.inviteKey ?? null : null;
    this.creatorKey = setup.creatorKey ?? null;
    this.passwordHash = pw ? await hashPassword(this.table.roomCode, pw) : null;
    this.table.state.seats = Array.from({ length: config.maxSeats }, () => null);
    this.configured = true;
    this.change(config);
    if (this.passwordHash) {
      // Sockets that connected before the room got its password must prove it now.
      for (const [connId, info] of this.table.conns) {
        if (connId === creatorConnId || !info.authorized) continue;
        info.authorized = false;
        this.table.view.synced.delete(connId);
        this.table.sendError(connId, 'PASSWORD_REQUIRED', 'Dieser Tisch ist passwortgeschützt.');
      }
    }
    return true;
  }

  change(patch: Partial<RoomConfig>): void {
    this.table.state.config = { ...this.table.state.config, ...patch };
    // A room nobody set up stays without a trace: looking at a random code must not fill the storage.
    if (this.configured) {
      const { passwordHash, inviteKey, creatorKey } = this;
      this.table.setupStore?.save({ config: this.table.state.config, passwordHash, inviteKey, creatorKey });
    }
  }

  applyPendingBlinds(): void {
    if (!this.pendingBlinds) return;
    this.change(this.pendingBlinds);
    this.pendingBlinds = null;
  }

  isCreator(candidate: string | undefined): boolean {
    return Boolean(candidate && this.creatorKey && safeEqual(candidate, this.creatorKey));
  }

  bringsInvite(candidate: string | undefined): boolean {
    const key = normalizeInviteKey(candidate);
    return Boolean(key && this.inviteKey && safeEqual(key, this.inviteKey));
  }
}
