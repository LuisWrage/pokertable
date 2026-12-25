import { sanitizeStateForPlayer } from '../../shared/engine/pokerEngine';
import type { LedgerEntry, PublicTableState } from '../../shared/types/protocol';
import type { CasualReport } from '../matchmaking/casualPool';
import type { Table } from './table';

/** What leaves the server: every connection gets its own sanitized view, and only when it changed. */
export class TableView {
  /** Per connection: fingerprint + viewer of the last state:sync (skip identical re-sends). */
  readonly synced = new Map<string, { fp: string; playerId: string | null }>();
  onCasualReport?: (report: CasualReport) => void;
  private lastReport = '';
  private lastReportAt = 0;

  constructor(private readonly table: Table) {}

  /**
   * Sends state:sync to every authorized connection whose view actually changed since the
   * last sync (server-state fingerprint + viewer identity). Rejected / no-op messages cost one
   * fingerprint and send nothing.
   */
  broadcast(): void {
    this.refresh();
    this.table.matchmaking.publish();
    if (this.onCasualReport && this.table.isPublic()) {
      // People only: a server seat makes room for a person, so it never blocks a chair in the directory.
      const report = { watching: this.table.conns.size, occupied: this.table.state.seats.filter(s => s && !this.table.players.get(s.playerId)?.isBot).length,
        running: !!this.table.hand && this.table.hand.phase !== 'complete',
        ...(this.table.publicCasual ? {} : { seats: this.table.state.config.maxSeats, closed: this.table.state.isPaused }) };
      const key = JSON.stringify(report);
      if (key !== this.lastReport || this.table.now() - this.lastReportAt > 30000) {
        this.lastReport = key;
        this.lastReportAt = this.table.now();
        this.onCasualReport(report);
      }
    }
    const fp = JSON.stringify(this.table.state);
    for (const [connId, info] of this.table.conns) {
      if (!info.authorized) continue; // password rooms: no state before authorization
      const last = this.synced.get(connId);
      if (last && last.fp === fp && last.playerId === info.playerId) continue;
      this.synced.set(connId, { fp, playerId: info.playerId });
      // ANTI-CHEAT: every connection only ever receives its own sanitized view.
      this.table.send(connId, { type: 'state:sync', state: sanitizeStateForPlayer(this.table.state, info.playerId), now: this.table.now() });
    }
  }

  /** The payload one viewer gets (null = spectator). */
  seenBy(playerId: string | null): PublicTableState {
    this.refresh();
    return sanitizeStateForPlayer(this.table.state, playerId);
  }

  /** Ledger and connection flags are derived right before each broadcast. */
  refresh(): void {
    const handLive = Boolean(this.table.hand && this.table.hand.phase !== 'complete');
    const rows: Array<{ order: number; entry: LedgerEntry }> = [];
    const push = (
      playerId: string,
      name: string,
      totalBuyIn: number,
      rebuyCount: number,
      currentStack: number,
      isBot: boolean
    ) => {
      if (totalBuyIn === 0) return;
      const entry: LedgerEntry = { playerId, name, totalBuyIn, rebuyCount, currentStack, netProfit: currentStack - totalBuyIn };
      if (isBot) entry.isBot = true;
      rows.push({ order: this.table.seating.ledgerOrder.get(playerId) ?? Number.MAX_SAFE_INTEGER, entry });
    };
    for (const meta of this.table.players.values()) {
      const seat = this.table.seatOf(meta);
      if (!seat) continue;
      seat.isConnected = meta.isBot || meta.connIds.size > 0;
      const currentStack = seat.stack + meta.pendingStackGrant + (handLive ? seat.totalCommitted : 0);
      push(meta.playerId, meta.name, meta.totalBuyIn, meta.rebuyCount, currentStack, meta.isBot && !meta.companion);
      if (meta.comp) seat.competitive = this.table.competitive.publicState(meta, currentStack);
    }
    for (const d of this.table.seating.departed.values()) push(d.playerId, d.name, d.totalBuyIn, d.rebuyCount, d.cashedOut, d.isBot && !d.companion);
    rows.sort((x, y) => x.order - y.order);
    this.table.state.ledger = rows.map((r) => r.entry);
    if (this.table.isCompetitive()) {
      for (const entry of this.table.state.ledger) if (entry.isBot) entry.isSimulatedOpponent = true;
    }
  }
}
